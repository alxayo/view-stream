const fs = require('fs');
const path = require('path');
const TokenService = require('./TokenService');

// Mock console methods to avoid cluttering test output
const originalConsole = {
  log: console.log,
  warn: console.warn,
  error: console.error
};

beforeAll(() => {
  console.log = jest.fn();
  console.warn = jest.fn();
  console.error = jest.fn();
});

afterAll(() => {
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
});

describe('TokenService', () => {
  let tokenService;
  let testTokenFilePath;
  let testDir;

  beforeEach(() => {
    // Create a temporary directory for test files
    testDir = path.join(__dirname, 'test-temp');
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir);
    }
    
    testTokenFilePath = path.join(testDir, 'test-tokens.json');
    tokenService = new TokenService(testTokenFilePath);
  });

  afterEach(async () => {
    // Clean up
    if (tokenService) {
      tokenService.destroy();
    }
    
    // Remove test files
    if (fs.existsSync(testTokenFilePath)) {
      fs.unlinkSync(testTokenFilePath);
    }
    
    if (fs.existsSync(testDir)) {
      fs.rmdirSync(testDir);
    }
  });

  describe('Token Loading from Valid Files', () => {
    test('should load tokens from valid JSON file', async () => {
      const validTokenData = {
        tokens: {
          'token123': {
            streamId: 'stream1',
            description: 'Test token for stream 1'
          },
          'token456': {
            streamId: 'stream2',
            description: 'Test token for stream 2'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(validTokenData, null, 2));
      
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(2);
      expect(tokenService.hasToken('token123')).toBe(true);
      expect(tokenService.hasToken('token456')).toBe(true);
      
      const token1 = tokenService.getToken('token123');
      expect(token1.streamId).toBe('stream1');
      expect(token1.description).toBe('Test token for stream 1');
    });

    test('should load tokens with expiration dates', async () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString(); // 24 hours from now
      const pastDate = new Date(Date.now() - 86400000).toISOString(); // 24 hours ago
      
      const tokenData = {
        tokens: {
          'validToken': {
            streamId: 'stream1',
            description: 'Valid token',
            expiresAt: futureDate
          },
          'expiredToken': {
            streamId: 'stream1',
            description: 'Expired token',
            expiresAt: pastDate
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(2);
      
      const validToken = tokenService.getToken('validToken');
      expect(validToken.expiresAt).toEqual(new Date(futureDate));
      
      const expiredToken = tokenService.getToken('expiredToken');
      expect(expiredToken.expiresAt).toEqual(new Date(pastDate));
    });

    test('should handle empty token file gracefully', async () => {
      const emptyTokenData = { tokens: {} };
      
      fs.writeFileSync(testTokenFilePath, JSON.stringify(emptyTokenData, null, 2));
      
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(0);
    });

    test('should skip invalid token entries and load valid ones', async () => {
      const mixedTokenData = {
        tokens: {
          'validToken': {
            streamId: 'stream1',
            description: 'Valid token'
          },
          'invalidToken1': {
            // Missing streamId
            description: 'Invalid token'
          },
          'invalidToken2': null,
          'validToken2': {
            streamId: 'stream2',
            description: 'Another valid token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(mixedTokenData, null, 2));
      
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(2);
      expect(tokenService.hasToken('validToken')).toBe(true);
      expect(tokenService.hasToken('validToken2')).toBe(true);
      expect(tokenService.hasToken('invalidToken1')).toBe(false);
      expect(tokenService.hasToken('invalidToken2')).toBe(false);
    });
  });

  describe('Token Loading from Invalid Files', () => {
    test('should handle non-existent token file', async () => {
      // Don't create the file
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(0);
    });

    test('should throw error for malformed JSON', async () => {
      fs.writeFileSync(testTokenFilePath, '{ invalid json }');
      
      await expect(tokenService.loadTokens()).rejects.toThrow();
      expect(tokenService.getTokenCount()).toBe(0);
    });

    test('should throw error for invalid file structure - missing tokens object', async () => {
      const invalidData = { notTokens: {} };
      fs.writeFileSync(testTokenFilePath, JSON.stringify(invalidData));
      
      await expect(tokenService.loadTokens()).rejects.toThrow('Token file must contain a "tokens" object');
    });

    test('should throw error for invalid file structure - non-object root', async () => {
      fs.writeFileSync(testTokenFilePath, '"just a string"');
      
      await expect(tokenService.loadTokens()).rejects.toThrow('Token file must contain a valid JSON object');
    });

    test('should throw error for invalid file structure - tokens is not object', async () => {
      const invalidData = { tokens: "not an object" };
      fs.writeFileSync(testTokenFilePath, JSON.stringify(invalidData));
      
      await expect(tokenService.loadTokens()).rejects.toThrow('Token file must contain a "tokens" object');
    });

    test('should skip tokens with invalid expiration dates', async () => {
      const tokenData = {
        tokens: {
          'validToken': {
            streamId: 'stream1',
            description: 'Valid token'
          },
          'invalidExpirationToken': {
            streamId: 'stream1',
            description: 'Token with invalid expiration',
            expiresAt: 'not-a-date'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      
      await tokenService.loadTokens();
      
      expect(tokenService.getTokenCount()).toBe(1);
      expect(tokenService.hasToken('validToken')).toBe(true);
      expect(tokenService.hasToken('invalidExpirationToken')).toBe(false);
    });
  });

  describe('Token Validation Scenarios', () => {
    beforeEach(async () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const pastDate = new Date(Date.now() - 86400000).toISOString();
      
      const tokenData = {
        tokens: {
          'validToken1': {
            streamId: 'stream1',
            description: 'Valid token for stream 1'
          },
          'validToken2': {
            streamId: 'stream2',
            description: 'Valid token for stream 2'
          },
          'expiredToken': {
            streamId: 'stream1',
            description: 'Expired token',
            expiresAt: pastDate
          },
          'futureToken': {
            streamId: 'stream1',
            description: 'Token with future expiration',
            expiresAt: futureDate
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.loadTokens();
    });

    test('should validate existing token for correct stream', () => {
      const result = tokenService.validateToken('validToken1', 'stream1');
      
      expect(result.isValid).toBe(true);
      expect(result.error).toBeNull();
      expect(result.streamId).toBe('stream1');
      expect(result.token).toBeDefined();
      expect(result.token.streamId).toBe('stream1');
    });

    test('should reject token for wrong stream', () => {
      const result = tokenService.validateToken('validToken1', 'stream2');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Token not authorized for this stream');
      expect(result.streamId).toBeNull();
      expect(result.token).toBeNull();
    });

    test('should reject non-existent token', () => {
      const result = tokenService.validateToken('nonExistentToken', 'stream1');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Invalid token');
      expect(result.streamId).toBeNull();
      expect(result.token).toBeNull();
    });

    test('should reject expired token', () => {
      const result = tokenService.validateToken('expiredToken', 'stream1');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Token has expired');
      expect(result.streamId).toBeNull();
      expect(result.token).toBeNull();
    });

    test('should accept token with future expiration', () => {
      const result = tokenService.validateToken('futureToken', 'stream1');
      
      expect(result.isValid).toBe(true);
      expect(result.error).toBeNull();
      expect(result.streamId).toBe('stream1');
      expect(result.token).toBeDefined();
    });

    test('should reject empty token', () => {
      const result = tokenService.validateToken('', 'stream1');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Token is required');
    });

    test('should reject null token', () => {
      const result = tokenService.validateToken(null, 'stream1');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Token is required');
    });

    test('should reject empty stream ID', () => {
      const result = tokenService.validateToken('validToken1', '');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Stream ID is required');
    });

    test('should reject null stream ID', () => {
      const result = tokenService.validateToken('validToken1', null);
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Stream ID is required');
    });
  });

  describe('Token Existence Validation', () => {
    beforeEach(async () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const pastDate = new Date(Date.now() - 86400000).toISOString();
      
      const tokenData = {
        tokens: {
          'validToken': {
            streamId: 'stream1',
            description: 'Valid token'
          },
          'expiredToken': {
            streamId: 'stream1',
            description: 'Expired token',
            expiresAt: pastDate
          },
          'futureToken': {
            streamId: 'stream2',
            description: 'Token with future expiration',
            expiresAt: futureDate
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.loadTokens();
    });

    test('should validate existing token without stream check', () => {
      const result = tokenService.validateTokenExists('validToken');
      
      expect(result.isValid).toBe(true);
      expect(result.error).toBeNull();
      expect(result.streamId).toBe('stream1');
      expect(result.token).toBeDefined();
    });

    test('should reject expired token', () => {
      const result = tokenService.validateTokenExists('expiredToken');
      
      expect(result.isValid).toBe(false);
      expect(result.error).toBe('Token has expired');
    });

    test('should accept token with future expiration', () => {
      const result = tokenService.validateTokenExists('futureToken');
      
      expect(result.isValid).toBe(true);
      expect(result.error).toBeNull();
      expect(result.streamId).toBe('stream2');
    });
  });

  describe('Stream-Token Association Methods', () => {
    beforeEach(async () => {
      const tokenData = {
        tokens: {
          'token1': { streamId: 'stream1', description: 'Token 1 for stream 1' },
          'token2': { streamId: 'stream1', description: 'Token 2 for stream 1' },
          'token3': { streamId: 'stream2', description: 'Token for stream 2' },
          'expiredToken': { 
            streamId: 'stream1', 
            description: 'Expired token',
            expiresAt: new Date(Date.now() - 86400000).toISOString()
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.loadTokens();
    });

    test('should get stream ID for valid token', () => {
      expect(tokenService.getStreamIdForToken('token1')).toBe('stream1');
      expect(tokenService.getStreamIdForToken('token3')).toBe('stream2');
    });

    test('should return null for non-existent token', () => {
      expect(tokenService.getStreamIdForToken('nonExistent')).toBeNull();
    });

    test('should get all valid tokens for a stream', () => {
      const stream1Tokens = tokenService.getTokensForStream('stream1');
      expect(stream1Tokens).toHaveLength(2);
      expect(stream1Tokens).toContain('token1');
      expect(stream1Tokens).toContain('token2');
      expect(stream1Tokens).not.toContain('expiredToken'); // Expired tokens should be excluded
    });

    test('should return empty array for stream with no tokens', () => {
      const tokens = tokenService.getTokensForStream('nonExistentStream');
      expect(tokens).toHaveLength(0);
    });

    test('should check if stream has valid tokens', () => {
      expect(tokenService.hasValidTokensForStream('stream1')).toBe(true);
      expect(tokenService.hasValidTokensForStream('stream2')).toBe(true);
      expect(tokenService.hasValidTokensForStream('nonExistentStream')).toBe(false);
    });
  });

  describe('File Watching and Hot-Reload Functionality', () => {
    test('should set up file watcher on initialization', async () => {
      const tokenData = {
        tokens: {
          'initialToken': {
            streamId: 'stream1',
            description: 'Initial token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      
      await tokenService.initialize();
      
      expect(tokenService.getTokenCount()).toBe(1);
      expect(tokenService.hasToken('initialToken')).toBe(true);
      
      // Verify file watcher is set up (check internal state)
      expect(tokenService.fileWatcher).toBeDefined();
    });

    test('should reload tokens when file is modified', async () => {
      const initialTokenData = {
        tokens: {
          'initialToken': {
            streamId: 'stream1',
            description: 'Initial token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(initialTokenData, null, 2));
      await tokenService.initialize();
      
      expect(tokenService.getTokenCount()).toBe(1);
      expect(tokenService.hasToken('initialToken')).toBe(true);

      // Simulate file modification by updating the file
      const updatedTokenData = {
        tokens: {
          'initialToken': {
            streamId: 'stream1',
            description: 'Initial token'
          },
          'newToken': {
            streamId: 'stream2',
            description: 'New token added'
          }
        }
      };

      // Wait a bit to ensure file modification time is different
      await new Promise(resolve => setTimeout(resolve, 100));
      
      fs.writeFileSync(testTokenFilePath, JSON.stringify(updatedTokenData, null, 2));
      
      // Wait for file watcher to trigger and reload
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      expect(tokenService.getTokenCount()).toBe(2);
      expect(tokenService.hasToken('initialToken')).toBe(true);
      expect(tokenService.hasToken('newToken')).toBe(true);
    });

    test('should handle file watcher errors gracefully', async () => {
      const tokenData = {
        tokens: {
          'testToken': {
            streamId: 'stream1',
            description: 'Test token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.initialize();
      
      expect(tokenService.getTokenCount()).toBe(1);

      // Simulate file corruption during hot-reload
      await new Promise(resolve => setTimeout(resolve, 100));
      fs.writeFileSync(testTokenFilePath, '{ invalid json }');
      
      // Wait for file watcher to trigger
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Should still have the original token (error should not clear existing tokens)
      expect(tokenService.getTokenCount()).toBe(1);
      expect(tokenService.hasToken('testToken')).toBe(true);
    });

    test('should clean up file watcher on destroy', async () => {
      const tokenData = {
        tokens: {
          'testToken': {
            streamId: 'stream1',
            description: 'Test token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.initialize();
      
      expect(tokenService.fileWatcher).toBeDefined();
      
      tokenService.destroy();
      
      expect(tokenService.fileWatcher).toBeNull();
      expect(tokenService.getTokenCount()).toBe(0);
    });

    test('should handle multiple file watcher setups', async () => {
      const tokenData = {
        tokens: {
          'testToken': {
            streamId: 'stream1',
            description: 'Test token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      
      // Set up file watcher multiple times
      tokenService.setupFileWatcher();
      const firstWatcher = tokenService.fileWatcher;
      
      tokenService.setupFileWatcher();
      const secondWatcher = tokenService.fileWatcher;
      
      // Should have cleaned up the first watcher and created a new one
      expect(firstWatcher).toBeDefined();
      expect(secondWatcher).toBeDefined();
      expect(tokenService.fileWatcher).toBe(secondWatcher);
    });

    test('should not reload if file modification time has not changed', async () => {
      const tokenData = {
        tokens: {
          'testToken': {
            streamId: 'stream1',
            description: 'Test token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.initialize();
      
      const initialCount = tokenService.getTokenCount();
      
      // Manually trigger the file watcher with same modification time
      const stats = fs.statSync(testTokenFilePath);
      if (tokenService.fileWatcher) {
        await tokenService.fileWatcher(stats, stats); // Same mtime
      }
      
      // Should not have reloaded
      expect(tokenService.getTokenCount()).toBe(initialCount);
    });

    test('should prevent concurrent loading operations', async () => {
      const tokenData = {
        tokens: {
          'testToken': {
            streamId: 'stream1',
            description: 'Test token'
          }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      
      // Start multiple load operations simultaneously
      const loadPromise1 = tokenService.loadTokens();
      const loadPromise2 = tokenService.loadTokens();
      const loadPromise3 = tokenService.loadTokens();
      
      await Promise.all([loadPromise1, loadPromise2, loadPromise3]);
      
      // Should have loaded tokens only once
      expect(tokenService.getTokenCount()).toBe(1);
      expect(tokenService.hasToken('testToken')).toBe(true);
    });
  });

  describe('Additional Utility Methods', () => {
    beforeEach(async () => {
      const tokenData = {
        tokens: {
          'token1': { streamId: 'stream1', description: 'Token 1' },
          'token2': { streamId: 'stream2', description: 'Token 2' }
        }
      };

      fs.writeFileSync(testTokenFilePath, JSON.stringify(tokenData, null, 2));
      await tokenService.loadTokens();
    });

    test('should get all tokens', () => {
      const allTokens = tokenService.getAllTokens();
      
      expect(allTokens).toBeInstanceOf(Map);
      expect(allTokens.size).toBe(2);
      expect(allTokens.has('token1')).toBe(true);
      expect(allTokens.has('token2')).toBe(true);
      
      // Should return a copy, not the original
      allTokens.clear();
      expect(tokenService.getTokenCount()).toBe(2);
    });

    test('should get token count', () => {
      expect(tokenService.getTokenCount()).toBe(2);
    });

    test('should check if token exists', () => {
      expect(tokenService.hasToken('token1')).toBe(true);
      expect(tokenService.hasToken('token2')).toBe(true);
      expect(tokenService.hasToken('nonExistent')).toBe(false);
    });

    test('should get token information', () => {
      const token1 = tokenService.getToken('token1');
      
      expect(token1).toBeDefined();
      expect(token1.streamId).toBe('stream1');
      expect(token1.description).toBe('Token 1');
      expect(token1.createdAt).toBeInstanceOf(Date);
      
      const nonExistent = tokenService.getToken('nonExistent');
      expect(nonExistent).toBeUndefined();
    });
  });

  describe('Token Structure Validation', () => {
    test('should validate correct token structure', () => {
      const validToken = {
        streamId: 'stream1',
        description: 'Valid token'
      };
      
      expect(tokenService.validateTokenStructure('token123', validToken)).toBe(true);
    });

    test('should reject token with missing streamId', () => {
      const invalidToken = {
        description: 'Token without streamId'
      };
      
      expect(tokenService.validateTokenStructure('token123', invalidToken)).toBe(false);
    });

    test('should reject token with empty streamId', () => {
      const invalidToken = {
        streamId: '',
        description: 'Token with empty streamId'
      };
      
      expect(tokenService.validateTokenStructure('token123', invalidToken)).toBe(false);
    });

    test('should reject token with non-string streamId', () => {
      const invalidToken = {
        streamId: 123,
        description: 'Token with numeric streamId'
      };
      
      expect(tokenService.validateTokenStructure('token123', invalidToken)).toBe(false);
    });

    test('should reject empty token ID', () => {
      const validToken = {
        streamId: 'stream1',
        description: 'Valid token'
      };
      
      expect(tokenService.validateTokenStructure('', validToken)).toBe(false);
      expect(tokenService.validateTokenStructure(null, validToken)).toBe(false);
    });

    test('should reject null or undefined token info', () => {
      expect(tokenService.validateTokenStructure('token123', null)).toBe(false);
      expect(tokenService.validateTokenStructure('token123', undefined)).toBe(false);
    });

    test('should accept token with valid expiration date', () => {
      const validToken = {
        streamId: 'stream1',
        description: 'Token with expiration',
        expiresAt: new Date().toISOString()
      };
      
      expect(tokenService.validateTokenStructure('token123', validToken)).toBe(true);
    });

    test('should reject token with invalid expiration date', () => {
      const invalidToken = {
        streamId: 'stream1',
        description: 'Token with invalid expiration',
        expiresAt: 'not-a-date'
      };
      
      expect(tokenService.validateTokenStructure('token123', invalidToken)).toBe(false);
    });
  });
});