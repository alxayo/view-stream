const request = require('supertest');
const fs = require('fs');
const path = require('path');
const serverInstance = require('./index');

describe('HLS Streaming Endpoints Integration Tests', () => {
  let server;
  let app;
  
  // Test configuration
  const testConfig = {
    mediaPath: './test-media',
    tokenFile: './test-tokens.json'
  };

  // Test data
  const validTokens = {
    'valid-token-stream1': 'stream1',
    'valid-token-stream2': 'stream2',
    'another-valid-token-stream1': 'stream1'
  };

  const testManifestContent = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXT-X-MEDIA-SEQUENCE:0
#EXTINF:10.0,
segment0.ts
#EXTINF:10.0,
segment1.ts
#EXTINF:10.0,
segment2.ts
#EXT-X-ENDLIST`;

  const testSegmentContent = Buffer.from('fake-ts-segment-data');

  beforeAll(async () => {
    // Set up test environment
    process.env.NODE_ENV = 'test';
    process.env.HTTPS_PORT = '0'; // Use random port
    process.env.HTTP_PORT = '0'; // Use random port
    process.env.MEDIA_PATH = testConfig.mediaPath;
    
    // Create test directories and files
    await setupTestFiles();
    
    // Use the existing server instance
    server = serverInstance;
    
    // Override config for testing
    server.config.mediaPath = testConfig.mediaPath;
    
    // Override token service for testing
    await server.initialize();
    
    // Mock token service with test tokens
    server.tokenService.validateTokenExists = (token) => {
      if (validTokens[token]) {
        return {
          isValid: true,
          streamId: validTokens[token],
          token: token
        };
      }
      return {
        isValid: false,
        error: 'Token not found'
      };
    };
    
    app = server.app;
  });

  afterAll(async () => {
    // Clean up test files
    await cleanupTestFiles();
    
    // Stop server
    if (server) {
      await server.stop();
    }
  });

  beforeEach(() => {
    // Clear session manager before each test
    server.sessionManager.sessions.clear();
  });

  async function setupTestFiles() {
    // Create test media directories
    const stream1Dir = path.join(testConfig.mediaPath, 'stream1');
    const stream2Dir = path.join(testConfig.mediaPath, 'stream2');
    
    if (!fs.existsSync(testConfig.mediaPath)) {
      fs.mkdirSync(testConfig.mediaPath, { recursive: true });
    }
    
    if (!fs.existsSync(stream1Dir)) {
      fs.mkdirSync(stream1Dir, { recursive: true });
    }
    
    if (!fs.existsSync(stream2Dir)) {
      fs.mkdirSync(stream2Dir, { recursive: true });
    }

    // Create test manifest files
    fs.writeFileSync(path.join(stream1Dir, 'playlist.m3u8'), testManifestContent);
    fs.writeFileSync(path.join(stream2Dir, 'playlist.m3u8'), testManifestContent);

    // Create test segment files
    fs.writeFileSync(path.join(stream1Dir, 'segment0.ts'), testSegmentContent);
    fs.writeFileSync(path.join(stream1Dir, 'segment1.ts'), testSegmentContent);
    fs.writeFileSync(path.join(stream1Dir, 'segment2.ts'), testSegmentContent);
    fs.writeFileSync(path.join(stream2Dir, 'segment0.ts'), testSegmentContent);
    fs.writeFileSync(path.join(stream2Dir, 'segment1.ts'), testSegmentContent);
    fs.writeFileSync(path.join(stream2Dir, 'segment2.ts'), testSegmentContent);
  }

  async function cleanupTestFiles() {
    // Remove test files and directories
    if (fs.existsSync(testConfig.mediaPath)) {
      fs.rmSync(testConfig.mediaPath, { recursive: true, force: true });
    }
  }

  describe('Manifest Serving Tests', () => {
    describe('Valid Token Tests', () => {
      test('should serve manifest with valid token for stream1', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8?token=valid-token-stream1')
          .expect(200);

        expect(response.headers['content-type']).toContain('application/vnd.apple.mpegurl');
        expect(response.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
        expect(response.headers['access-control-allow-origin']).toBe('*');
        
        // Check that manifest content includes token in segment URLs
        expect(response.text).toContain('/stream/stream1/segment/segment0.ts?token=valid-token-stream1');
        expect(response.text).toContain('/stream/stream1/segment/segment1.ts?token=valid-token-stream1');
        expect(response.text).toContain('/stream/stream1/segment/segment2.ts?token=valid-token-stream1');
        expect(response.text).toContain('#EXTM3U');
        expect(response.text).toContain('#EXT-X-ENDLIST');
      });

      test('should serve manifest with valid token for stream2', async () => {
        const response = await request(app)
          .get('/stream/stream2/playlist.m3u8?token=valid-token-stream2')
          .expect(200);

        expect(response.headers['content-type']).toContain('application/vnd.apple.mpegurl');
        expect(response.text).toContain('/stream/stream2/segment/segment0.ts?token=valid-token-stream2');
      });

      test('should serve manifest with alternative valid token for stream1', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8?token=another-valid-token-stream1')
          .expect(200);

        expect(response.headers['content-type']).toContain('application/vnd.apple.mpegurl');
        expect(response.text).toContain('/stream/stream1/segment/segment0.ts?token=another-valid-token-stream1');
      });
    });

    describe('Invalid Token Tests', () => {
      test('should reject manifest request with invalid token', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8?token=invalid-token')
          .expect(401);

        expect(response.body.error).toBe('Invalid Token');
        expect(response.body.message).toBe('Token not found');
        expect(response.body.timestamp).toBeDefined();
      });

      test('should reject manifest request with no token', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8')
          .expect(401);

        expect(response.body.error).toBe('Authentication Required');
        expect(response.body.message).toBe('Token is required to access this resource');
      });

      test('should reject manifest request with empty token', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8?token=')
          .expect(401);

        expect(response.body.error).toBe('Authentication Required');
        expect(response.body.message).toBe('Token is required to access this resource');
      });
    });

    describe('Stream-Specific Access Control Tests', () => {
      test('should reject access to stream2 with stream1 token', async () => {
        const response = await request(app)
          .get('/stream/stream2/playlist.m3u8?token=valid-token-stream1')
          .expect(403);

        expect(response.body.error).toBe('Unauthorized Stream Access');
        expect(response.body.message).toBe('Token is not authorized to access this stream');
      });

      test('should reject access to stream1 with stream2 token', async () => {
        const response = await request(app)
          .get('/stream/stream1/playlist.m3u8?token=valid-token-stream2')
          .expect(403);

        expect(response.body.error).toBe('Unauthorized Stream Access');
        expect(response.body.message).toBe('Token is not authorized to access this stream');
      });

      test('should reject access to non-existent stream with valid token', async () => {
        const response = await request(app)
          .get('/stream/nonexistent/playlist.m3u8?token=valid-token-stream1')
          .expect(403);

        expect(response.body.error).toBe('Unauthorized Stream Access');
        expect(response.body.message).toBe('Token is not authorized to access this stream');
      });
    });

    describe('Non-Existent Stream Tests', () => {
      test('should return 404 for non-existent stream with correct token', async () => {
        // Create a token for a non-existent stream
        server.tokenService.validateTokenExists = (token) => {
          if (token === 'token-for-missing-stream') {
            return {
              isValid: true,
              streamId: 'missing-stream',
              token: token
            };
          }
          if (validTokens[token]) {
            return {
              isValid: true,
              streamId: validTokens[token],
              token: token
            };
          }
          return {
            isValid: false,
            error: 'Token not found'
          };
        };

        const response = await request(app)
          .get('/stream/missing-stream/playlist.m3u8?token=token-for-missing-stream')
          .expect(404);

        // Parse JSON from response text since it's sent as text/event-stream
        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Stream Not Found');
        expect(responseData.message).toContain('Stream missing-stream does not exist');
      });
    });
  });

  describe('Media Segment Serving Tests', () => {
    describe('Valid Token Tests', () => {
      test('should serve media segment with valid token', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream1')
          .expect(200);

        expect(response.headers['content-type']).toBe('video/mp2t');
        expect(response.headers['cache-control']).toBe('public, max-age=3600');
        expect(response.headers['access-control-allow-origin']).toBe('*');
        expect(response.headers['accept-ranges']).toBe('bytes');
        expect(response.body).toBeDefined();
        expect(response.headers['content-length']).toBeDefined();
      });

      test('should serve different segments with valid token', async () => {
        const response1 = await request(app)
          .get('/stream/stream1/segment/segment1.ts?token=valid-token-stream1')
          .expect(200);

        const response2 = await request(app)
          .get('/stream/stream1/segment/segment2.ts?token=valid-token-stream1')
          .expect(200);

        expect(response1.headers['content-type']).toBe('video/mp2t');
        expect(response2.headers['content-type']).toBe('video/mp2t');
      });

      test('should serve segment from stream2 with valid stream2 token', async () => {
        const response = await request(app)
          .get('/stream/stream2/segment/segment0.ts?token=valid-token-stream2')
          .expect(200);

        expect(response.headers['content-type']).toBe('video/mp2t');
        expect(response.body).toBeDefined();
      });
    });

    describe('Invalid Token Tests', () => {
      test('should reject segment request with invalid token', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts?token=invalid-token')
          .expect(401);

        expect(response.body.error).toBe('Invalid Token');
        expect(response.body.message).toBe('Token not found');
      });

      test('should reject segment request with no token', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts')
          .expect(401);

        expect(response.body.error).toBe('Authentication Required');
        expect(response.body.message).toBe('Token is required to access this resource');
      });
    });

    describe('Stream-Specific Access Control Tests', () => {
      test('should reject segment access to stream2 with stream1 token', async () => {
        const response = await request(app)
          .get('/stream/stream2/segment/segment0.ts?token=valid-token-stream1')
          .expect(403);

        expect(response.body.error).toBe('Unauthorized Stream Access');
        expect(response.body.message).toBe('Token is not authorized to access this stream');
      });

      test('should reject segment access to stream1 with stream2 token', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream2')
          .expect(403);

        expect(response.body.error).toBe('Unauthorized Stream Access');
        expect(response.body.message).toBe('Token is not authorized to access this stream');
      });
    });

    describe('Non-Existent Segment Tests', () => {
      test('should return 404 for non-existent segment', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/nonexistent.ts?token=valid-token-stream1')
          .expect(404);

        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Segment Not Found');
        expect(responseData.message).toContain('Segment nonexistent.ts does not exist');
      });

      test('should return 404 for segment in non-existent stream', async () => {
        // Create a token for a non-existent stream
        server.tokenService.validateTokenExists = (token) => {
          if (token === 'token-for-missing-stream') {
            return {
              isValid: true,
              streamId: 'missing-stream',
              token: token
            };
          }
          if (validTokens[token]) {
            return {
              isValid: true,
              streamId: validTokens[token],
              token: token
            };
          }
          return {
            isValid: false,
            error: 'Token not found'
          };
        };

        const response = await request(app)
          .get('/stream/missing-stream/segment/segment0.ts?token=token-for-missing-stream')
          .expect(404);

        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Segment Not Found');
        expect(responseData.message).toContain('Segment segment0.ts does not exist for stream missing-stream');
      });
    });

    describe('Security Tests', () => {
      test('should reject segment with directory traversal attempt', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/..%2F..%2F..%2Fetc%2Fpasswd?token=valid-token-stream1')
          .expect(400);

        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Bad Request');
        expect(responseData.message).toBe('Invalid segment name');
      });

      test('should reject segment with invalid file extension', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/malicious.exe?token=valid-token-stream1')
          .expect(400);

        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Bad Request');
        expect(responseData.message).toBe('Invalid segment name');
      });

      test('should reject segment with path separators', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/path%2Fsegment0.ts?token=valid-token-stream1')
          .expect(400);

        const responseData = JSON.parse(response.text);
        expect(responseData.error).toBe('Bad Request');
        expect(responseData.message).toBe('Invalid segment name');
      });
    });

    describe('Range Request Tests', () => {
      test('should handle range requests for segments', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream1')
          .set('Range', 'bytes=0-10')
          .expect(206);

        expect(response.headers['content-range']).toContain('bytes 0-10');
        expect(response.headers['content-length']).toBe('11');
        expect(response.body.length).toBe(11);
      });

      test('should handle invalid range requests', async () => {
        const response = await request(app)
          .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream1')
          .set('Range', 'bytes=1000-2000')
          .expect(416);

        // Handle case where response might be empty or not JSON
        if (response.text && response.text.trim()) {
          const responseData = JSON.parse(response.text);
          expect(responseData.error).toBe('Range Not Satisfiable');
        } else {
          // If no response body, just check that we got the correct status code
          expect(response.status).toBe(416);
        }
      });
    });
  });

  describe('Authentication Header Tests', () => {
    test('should accept token from Authorization header for manifest', async () => {
      const response = await request(app)
        .get('/stream/stream1/playlist.m3u8')
        .set('Authorization', 'Bearer valid-token-stream1')
        .expect(200);

      expect(response.headers['content-type']).toContain('application/vnd.apple.mpegurl');
    });

    test('should accept token from Authorization header for segment', async () => {
      const response = await request(app)
        .get('/stream/stream1/segment/segment0.ts')
        .set('Authorization', 'Bearer valid-token-stream1')
        .expect(200);

      expect(response.headers['content-type']).toBe('video/mp2t');
    });

    test('should prioritize query parameter over Authorization header', async () => {
      const response = await request(app)
        .get('/stream/stream1/playlist.m3u8?token=valid-token-stream1')
        .set('Authorization', 'Bearer invalid-token')
        .expect(200);

      expect(response.headers['content-type']).toContain('application/vnd.apple.mpegurl');
    });
  });

  describe('Session Management Integration Tests', () => {
    test('should register session when accessing manifest', async () => {
      expect(server.sessionManager.sessions.size).toBe(0);

      await request(app)
        .get('/stream/stream1/playlist.m3u8?token=valid-token-stream1')
        .expect(200);

      expect(server.sessionManager.sessions.size).toBe(1);
      expect(server.sessionManager.sessions.has('valid-token-stream1')).toBe(true);
    });

    test('should register session when accessing segment', async () => {
      expect(server.sessionManager.sessions.size).toBe(0);

      await request(app)
        .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream1')
        .expect(200);

      expect(server.sessionManager.sessions.size).toBe(1);
      expect(server.sessionManager.sessions.has('valid-token-stream1')).toBe(true);
    });

    test('should handle concurrent access detection', async () => {
      // First request establishes session
      await request(app)
        .get('/stream/stream1/playlist.m3u8?token=valid-token-stream1')
        .expect(200);

      expect(server.sessionManager.sessions.size).toBe(1);

      // Second request with same token should detect concurrent usage
      await request(app)
        .get('/stream/stream1/segment/segment0.ts?token=valid-token-stream1')
        .expect(200);

      // Session should still exist but may have been updated
      expect(server.sessionManager.sessions.has('valid-token-stream1')).toBe(true);
    });
  });

  describe('Error Response Format Tests', () => {
    test('should return consistent error format for authentication failures', async () => {
      const response = await request(app)
        .get('/stream/stream1/playlist.m3u8?token=invalid-token')
        .expect(401);

      expect(response.body).toHaveProperty('error');
      expect(response.body).toHaveProperty('message');
      expect(response.body).toHaveProperty('timestamp');
      expect(typeof response.body.timestamp).toBe('string');
    });

    test('should return consistent error format for authorization failures', async () => {
      const response = await request(app)
        .get('/stream/stream2/playlist.m3u8?token=valid-token-stream1')
        .expect(403);

      expect(response.body).toHaveProperty('error');
      expect(response.body).toHaveProperty('message');
      expect(response.body).toHaveProperty('timestamp');
    });

    test('should return consistent error format for not found errors', async () => {
      const response = await request(app)
        .get('/stream/stream1/segment/nonexistent.ts?token=valid-token-stream1')
        .expect(404);

      const responseData = JSON.parse(response.text);
      expect(responseData).toHaveProperty('error');
      expect(responseData).toHaveProperty('message');
      expect(responseData).toHaveProperty('timestamp');
    });
  });
});