import db from '../db/connection';
import { maxPublishAttempts, processDuePosts } from '../services/schedulerService';
import { publishPost } from '../services/metaService';
import { createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

// Only the Meta call is mocked; the queue, statuses and database are real.
jest.mock('../services/metaService', () => ({
  ...jest.requireActual('../services/metaService'),
  publishPost: jest.fn(),
}));

const mockPublish = publishPost as jest.Mock;
const email = 'scheduler@example.com';
const minutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();

describe('Scheduler: processDuePosts', () => {
  let user: TestUser;
  let postId: number;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  const schedule = async (scheduledAt: string, status: 'pending' | 'sent' | 'failed' = 'pending') => {
    const [row] = await db('scheduled_posts')
      .insert({ user_id: user.id, post_id: postId, platform: 'instagram', variation_index: 1, scheduled_at: scheduledAt, status })
      .returning('id');
    return row.id as number;
  };
  const statusOf = async (id: number) => (await db('scheduled_posts').where({ id }).first()).status;

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(email);
    postId = await insertPost(user.id, await createBrief(user.token));
  });

  beforeEach(async () => {
    mockPublish.mockReset();
    await db('scheduled_posts').where({ user_id: user.id }).del();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await removeUsers(email);
    await db.destroy();
  });

  it('publishes a due post with the chosen variation text and marks it sent', async () => {
    mockPublish.mockResolvedValue({ success: true, metaPostId: '17000000000000001' });
    const id = await schedule(minutes(-1));

    await processDuePosts();

    expect(mockPublish).toHaveBeenCalledWith(id, 'instagram', 'Variation two');
    expect(await statusOf(id)).toBe('sent');
  });

  it('marks a post failed when Meta reports a failure', async () => {
    mockPublish.mockResolvedValue({ success: false, error: 'Meta API error' });
    const id = await schedule(minutes(-1));

    await processDuePosts();

    expect(await statusOf(id)).toBe('failed');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('leaves future, already-sent and already-failed posts alone', async () => {
    mockPublish.mockResolvedValue({ success: true, metaPostId: '17000000000000002' });
    const future = await schedule(minutes(30));
    const sent = await schedule(minutes(-5), 'sent');
    const failed = await schedule(minutes(-5), 'failed');

    await processDuePosts();

    expect(mockPublish).not.toHaveBeenCalled();
    expect([await statusOf(future), await statusOf(sent), await statusOf(failed)]).toEqual(['pending', 'sent', 'failed']);
  });

  it('does nothing when the queue is empty', async () => {
    await expect(processDuePosts()).resolves.toBeUndefined();
    expect(mockPublish).not.toHaveBeenCalled();
  });

  // Regression: one post throwing used to abort the batch, stranding every post after it.
  it('keeps going when publishing one post throws, and leaves that post pending to retry', async () => {
    const first = await schedule(minutes(-10));
    const second = await schedule(minutes(-5));
    mockPublish.mockImplementation(async (id: number) => {
      if (id === first) throw new Error('network down');
      return { success: true, metaPostId: '17000000000000003' };
    });

    await processDuePosts();

    expect(await statusOf(first)).toBe('pending');
    expect(await statusOf(second)).toBe('sent');
    expect(errorSpy).toHaveBeenCalled();
  });

  // Regression: a slow run overlapping the next tick would publish the same post twice.
  it('does not run two passes at once', async () => {
    let release!: () => void;
    mockPublish.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ success: true, metaPostId: '17000000000000004' }); }));
    const id = await schedule(minutes(-1));

    const firstRun = processDuePosts();
    await new Promise((r) => setTimeout(r, 100));
    await processDuePosts(); // overlapping call must be a no-op
    expect(mockPublish).toHaveBeenCalledTimes(1);

    release();
    await firstRun;
    expect(await statusOf(id)).toBe('sent');
  });
  // Regression: a post whose publishing always threw used to be retried every minute, forever.
  describe('retry cap', () => {
    const row = (id: number) => db('scheduled_posts').where({ id }).first();
    const logFor = (id: number) => db('publish_log').where({ scheduled_post_id: id });
    const saved = process.env.SCHEDULER_MAX_ATTEMPTS;
    afterEach(() => {
      if (saved === undefined) delete process.env.SCHEDULER_MAX_ATTEMPTS;
      else process.env.SCHEDULER_MAX_ATTEMPTS = saved;
    });

    it('counts each failed attempt, remembers why, and keeps the post pending below the cap', async () => {
      mockPublish.mockRejectedValue(new Error('network down'));
      const id = await schedule(minutes(-1));

      await processDuePosts();
      expect(await row(id)).toMatchObject({ status: 'pending', attempts: 1, last_error: 'network down' });
      await processDuePosts();
      expect(await row(id)).toMatchObject({ status: 'pending', attempts: 2 });
      expect(await logFor(id)).toHaveLength(0); // nothing is shown to the user until it gives up
    });

    it('gives up at the cap: marks the post failed, logs the reason for the user, and never tries again', async () => {
      mockPublish.mockRejectedValue(new Error('network down'));
      const id = await schedule(minutes(-1));

      for (let i = 0; i < maxPublishAttempts(); i++) await processDuePosts();

      expect(await row(id)).toMatchObject({ status: 'failed', attempts: 3 });
      const log = await logFor(id);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ status: 'failed', meta_post_id: null, error_message: 'Gave up after 3 attempts: network down' });

      mockPublish.mockClear();
      await processDuePosts();
      await processDuePosts();
      expect(mockPublish).not.toHaveBeenCalled(); // a failed post is out of the queue for good
      expect(await row(id)).toMatchObject({ status: 'failed', attempts: 3 });
    });

    it('still publishes a post that fails once and then succeeds', async () => {
      mockPublish.mockRejectedValueOnce(new Error('blip')).mockResolvedValue({ success: true, metaPostId: '17000000000000005' });
      const id = await schedule(minutes(-1));

      await processDuePosts();
      expect(await row(id)).toMatchObject({ status: 'pending', attempts: 1 });
      await processDuePosts();

      expect(await row(id)).toMatchObject({ status: 'sent' });
      expect(await logFor(id)).toHaveLength(0); // the (mocked) publish writes its own log row; we added none
    });

    it('one stubborn post exhausts only its own attempts, not its neighbours\'', async () => {
      const bad = await schedule(minutes(-10));
      const good = await schedule(minutes(-5));
      mockPublish.mockImplementation(async (id: number) => {
        if (id === bad) throw new Error('always fails');
        return { success: true, metaPostId: '17000000000000006' };
      });

      for (let i = 0; i < 4; i++) await processDuePosts();

      expect(await row(bad)).toMatchObject({ status: 'failed', attempts: 3 });
      expect(await row(good)).toMatchObject({ status: 'sent', attempts: 0 });
      expect(mockPublish.mock.calls.filter(([id]) => id === good)).toHaveLength(1);
    });

    it('keeps the stored reason bounded', async () => {
      mockPublish.mockRejectedValue(new Error('x'.repeat(5000)));
      const id = await schedule(minutes(-1));

      await processDuePosts();

      expect((await row(id)).last_error).toHaveLength(500);
    });

    it('is configurable with SCHEDULER_MAX_ATTEMPTS and ignores invalid values', async () => {
      delete process.env.SCHEDULER_MAX_ATTEMPTS;
      expect(maxPublishAttempts()).toBe(3);
      for (const bad of ['abc', '0', '-2', '1.5', '']) {
        process.env.SCHEDULER_MAX_ATTEMPTS = bad;
        expect(maxPublishAttempts()).toBe(3);
      }

      process.env.SCHEDULER_MAX_ATTEMPTS = '1';
      mockPublish.mockRejectedValue(new Error('once is enough'));
      const id = await schedule(minutes(-1));
      await processDuePosts();
      expect(await row(id)).toMatchObject({ status: 'failed', attempts: 1 });
    });
  });
});
