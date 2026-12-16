import { stripMarkdown } from '../services/captionService';

// Instagram and Facebook show markdown as typed, so captions must not carry it.

describe('stripMarkdown', () => {
  it('removes single-asterisk emphasis', () => {
    expect(stripMarkdown('Make *your* night unforgettable!')).toBe('Make your night unforgettable!');
  });

  it('removes bold and underscore bold', () => {
    expect(stripMarkdown('**Big news:** we open __today__ at 9.')).toBe('Big news: we open today at 9.');
  });

  it('removes heading markers at the start of a line', () => {
    expect(stripMarkdown('## Weekend special\nFresh bread daily')).toBe('Weekend special\nFresh bread daily');
  });

  it('keeps hashtags, lone asterisks and snake_case', () => {
    const text = 'Rated 5 * by locals #small_business #SparkEvents\n#tbt';
    expect(stripMarkdown(text)).toBe(text);
  });

  it('leaves plain captions unchanged', () => {
    const text = 'Fresh sourdough at 4am 🍞 Come say hi! #bakery #local';
    expect(stripMarkdown(text)).toBe(text);
  });
});
