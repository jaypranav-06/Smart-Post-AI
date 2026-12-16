import http from 'http';
import dotenv from 'dotenv';
import path from 'path';

// Load test env vars before any test runs
dotenv.config({ path: path.resolve(__dirname, '../../.env.test') });

// Tests stand in for the AI with a Groq-shaped reply; a real Gemini key would make Gemini answer first.
// Tests that cover Gemini set the key themselves.
process.env.GEMINI_API_KEY = ''; // empty, not deleted, so a later dotenv load of .env cannot fill it in

// supertest starts a throwaway server on a random port for every request. Node's default agent keeps sockets
// alive, so a later request (possibly from another test file, whose server has since been torn down) can be
// sent down a stale socket, and idle sockets can keep jest from exiting. One request per connection avoids both.
http.globalAgent = new http.Agent({ keepAlive: false });
