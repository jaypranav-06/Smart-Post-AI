import http from 'http';
import dotenv from 'dotenv';
import path from 'path';

// Load test env vars before any test runs
dotenv.config({ path: path.resolve(__dirname, '../../.env.test') });

// supertest starts a throwaway server on a random port for every request. Node's default agent keeps sockets
// alive, so a later request (possibly from another test file, whose server has since been torn down) can be
// sent down a stale socket, and idle sockets can keep jest from exiting. One request per connection avoids both.
http.globalAgent = new http.Agent({ keepAlive: false });
