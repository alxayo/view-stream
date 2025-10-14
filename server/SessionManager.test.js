const SessionManager = require('./SessionManager');

describe('SessionManager', () => {
  let sessionManager;
  let mockResponse1, mockResponse2;

  beforeEach(() => {
    sessionManager = new SessionManager();
    
    // Mock HTTP response objects
    mockResponse1 = {
      req: { ip: '192.168.1.1', get: () => 'TestAgent/1.0' },
      headersSent: false,
      write: jest.fn()
    };
    
    mockResponse2 = {
      req: { ip: '192.168.1.2', get: () => 'TestAgent/2.0' },
      headersSent: false,
      write: jest.fn()
    };
  });

  afterEach(() => {
    sessionManager.destroy();
  });

  describe('Session Registration and Lookup', () => {
    test('should register a new session successfully', () => {
      const session = sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      expect(session.token).toBe('token123');
      expect(session.clientId).toBe('client1');
      expect(session.streamId).toBe('stream1');
      expect(session.connectedAt).toBeInstanceOf(Date);
      expect(session.lastActivity).toBeInstanceOf(Date);
    });

    test('should lookup existing session', () => {
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      const session = sessionManager.getSession('token123');
      
      expect(session).not.toBeNull();
      expect(session.clientId).toBe('client1');
    });

    test('should return null for non-existent session', () => {
      const session = sessionManager.getSession('nonexistent');
      expect(session).toBeNull();
    });

    test('should check if token is in use', () => {
      expect(sessionManager.isTokenInUse('token123')).toBe(false);
      
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      expect(sessionManager.isTokenInUse('token123')).toBe(true);
    });
  });

  describe('Concurrent Usage Detection', () => {
    test('should detect concurrent usage when same token is used by different client', () => {
      const eventSpy = jest.fn();
      sessionManager.on('concurrentUsageDetected', eventSpy);
      
      // Register first session
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Register second session with same token but different client
      sessionManager.registerSession('token123', 'client2', 'stream1', mockResponse2);
      
      expect(eventSpy).toHaveBeenCalledWith({
        token: 'token123',
        previousClientId: 'client1',
        newClientId: 'client2',
        streamId: 'stream1',
        detectedAt: expect.any(Date)
      });
    });

    test('should terminate previous session when concurrent usage detected', () => {
      const terminatedSpy = jest.fn();
      sessionManager.on('sessionTerminated', terminatedSpy);
      
      // Register first session
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Register second session - should terminate first
      sessionManager.registerSession('token123', 'client2', 'stream1', mockResponse2);
      
      expect(terminatedSpy).toHaveBeenCalledWith({
        token: 'token123',
        clientId: 'client1',
        streamId: 'stream1',
        reason: 'Concurrent usage detected - new client connected',
        terminatedAt: expect.any(Date)
      });
      
      // Only the new session should remain
      const currentSession = sessionManager.getSession('token123');
      expect(currentSession.clientId).toBe('client2');
    });

    test('should notify previous client about session conflict', () => {
      // Register first session
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Register second session - should notify first client
      sessionManager.registerSession('token123', 'client2', 'stream1', mockResponse2);
      
      expect(mockResponse1.write).toHaveBeenCalledWith('event: sessionConflict\n');
      expect(mockResponse1.write).toHaveBeenCalledWith(
        expect.stringContaining('Token is being used by another client')
      );
    });

    test('should check concurrent usage correctly', () => {
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Same client - no concurrent usage
      let result = sessionManager.checkConcurrentUsage('token123', 'client1');
      expect(result.hasConcurrentUsage).toBe(false);
      
      // Different client - concurrent usage
      result = sessionManager.checkConcurrentUsage('token123', 'client2');
      expect(result.hasConcurrentUsage).toBe(true);
      expect(result.existingSession.clientId).toBe('client1');
    });
  });

  describe('Session Management', () => {
    test('should update activity timestamp', (done) => {
      const session = sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      const originalActivity = session.lastActivity;
      
      // Wait a bit and update activity
      setTimeout(() => {
        sessionManager.updateActivity('token123');
        const updatedSession = sessionManager.getSession('token123');
        expect(updatedSession.lastActivity.getTime()).toBeGreaterThan(originalActivity.getTime());
        done();
      }, 10);
    });

    test('should handle activity update for non-existent session', () => {
      // Should not throw error when updating activity for non-existent session
      expect(() => {
        sessionManager.updateActivity('nonexistent');
      }).not.toThrow();
    });

    test('should terminate session manually', () => {
      const terminatedSpy = jest.fn();
      sessionManager.on('sessionTerminated', terminatedSpy);
      
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      const result = sessionManager.terminateSession('token123', 'Manual termination');
      expect(result).toBe(true);
      expect(sessionManager.getSession('token123')).toBeNull();
      
      expect(terminatedSpy).toHaveBeenCalledWith({
        token: 'token123',
        clientId: 'client1',
        streamId: 'stream1',
        reason: 'Manual termination',
        terminatedAt: expect.any(Date)
      });
    });

    test('should return false when terminating non-existent session', () => {
      const result = sessionManager.terminateSession('nonexistent', 'Test');
      expect(result).toBe(false);
    });

    test('should get all active sessions', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream2', mockResponse2);
      
      const allSessions = sessionManager.getAllSessions();
      expect(allSessions).toHaveLength(2);
      expect(allSessions.map(s => s.token)).toContain('token1');
      expect(allSessions.map(s => s.token)).toContain('token2');
    });

    test('should get sessions for specific stream', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream2', mockResponse2);
      sessionManager.registerSession('token3', 'client3', 'stream1', mockResponse1);
      
      const stream1Sessions = sessionManager.getSessionsForStream('stream1');
      expect(stream1Sessions).toHaveLength(2);
      expect(stream1Sessions.every(s => s.streamId === 'stream1')).toBe(true);
      
      const stream2Sessions = sessionManager.getSessionsForStream('stream2');
      expect(stream2Sessions).toHaveLength(1);
      expect(stream2Sessions[0].streamId).toBe('stream2');
    });

    test('should provide session statistics', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream1', mockResponse2);
      sessionManager.registerSession('token3', 'client3', 'stream2', mockResponse1);
      
      const stats = sessionManager.getStats();
      expect(stats.totalSessions).toBe(3);
      expect(stats.sessionsByStream.stream1).toBe(2);
      expect(stats.sessionsByStream.stream2).toBe(1);
      expect(typeof stats.oldestSession).toBe('number');
      expect(stats.oldestSession).toBeGreaterThan(0);
    });

    test('should provide empty statistics when no sessions exist', () => {
      const stats = sessionManager.getStats();
      expect(stats.totalSessions).toBe(0);
      expect(stats.sessionsByStream).toEqual({});
      expect(stats.oldestSession).toBeNull();
    });

    test('should get concurrent usage statistics', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream2', mockResponse2);
      
      const stats = sessionManager.getConcurrentUsageStats();
      expect(stats.totalConcurrentTokens).toBe(0);
      expect(stats.concurrentTokenDetails).toEqual([]);
    });

    test('should properly destroy and cleanup resources', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream2', mockResponse2);
      
      // Verify sessions exist before destroy
      expect(sessionManager.getAllSessions()).toHaveLength(2);
      
      // Manually terminate sessions to test cleanup
      sessionManager.terminateSession('token1', 'Manual cleanup');
      sessionManager.terminateSession('token2', 'Manual cleanup');
      
      // Verify sessions are cleaned up
      expect(sessionManager.getAllSessions()).toHaveLength(0);
      
      // Test that destroy clears intervals and listeners
      const originalInterval = sessionManager.cleanupInterval;
      sessionManager.destroy();
      
      // Cleanup interval should be cleared
      expect(sessionManager.cleanupInterval).toBeNull();
    });
  });

  describe('Session Cleanup and Expiration', () => {
    test('should cleanup expired sessions based on timeout', (done) => {
      const expiredSpy = jest.fn();
      sessionManager.on('sessionsExpired', expiredSpy);
      
      // Set a very short timeout for testing
      sessionManager.setSessionTimeout(50); // 50ms
      
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Wait for session to expire and cleanup to run
      setTimeout(() => {
        sessionManager.cleanupExpiredSessions();
        
        expect(expiredSpy).toHaveBeenCalledWith({
          count: 1,
          tokens: ['token123'],
          cleanedAt: expect.any(Date)
        });
        
        expect(sessionManager.getSession('token123')).toBeNull();
        done();
      }, 100);
    });

    test('should not cleanup active sessions', () => {
      sessionManager.setSessionTimeout(1000); // 1 second
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      // Update activity to keep session alive
      sessionManager.updateActivity('token123');
      
      sessionManager.cleanupExpiredSessions();
      
      // Session should still exist
      expect(sessionManager.getSession('token123')).not.toBeNull();
    });

    test('should handle cleanup of multiple expired sessions', (done) => {
      sessionManager.setSessionTimeout(50); // 50ms
      
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream2', mockResponse2);
      
      setTimeout(() => {
        sessionManager.cleanupExpiredSessions();
        
        expect(sessionManager.getSession('token1')).toBeNull();
        expect(sessionManager.getSession('token2')).toBeNull();
        expect(sessionManager.getAllSessions()).toHaveLength(0);
        done();
      }, 100);
    });

    test('should emit sessionTerminated events during cleanup', (done) => {
      const terminatedSpy = jest.fn();
      sessionManager.on('sessionTerminated', terminatedSpy);
      sessionManager.setSessionTimeout(50);
      
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      setTimeout(() => {
        sessionManager.cleanupExpiredSessions();
        
        expect(terminatedSpy).toHaveBeenCalledWith({
          token: 'token123',
          clientId: 'client1',
          streamId: 'stream1',
          reason: 'Session expired due to inactivity',
          terminatedAt: expect.any(Date)
        });
        done();
      }, 100);
    });
  });

  describe('Client Notifications', () => {
    test('should send notification to specific session', () => {
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      const result = sessionManager.notifySession('token123', 'testEvent', { message: 'test' });
      expect(result).toBe(true);
      expect(mockResponse1.write).toHaveBeenCalledWith('event: testEvent\n');
    });

    test('should broadcast to all sessions in a stream', () => {
      sessionManager.registerSession('token1', 'client1', 'stream1', mockResponse1);
      sessionManager.registerSession('token2', 'client2', 'stream1', mockResponse2);
      
      const notifiedCount = sessionManager.broadcastToStream('stream1', 'streamEvent', { data: 'test' });
      expect(notifiedCount).toBe(2);
    });

    test('should force terminate token with notification', () => {
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponse1);
      
      const result = sessionManager.forceTerminateToken('token123', 'Access revoked');
      expect(result).toBe(true);
      expect(mockResponse1.write).toHaveBeenCalledWith('event: sessionTerminated\n');
      expect(sessionManager.getSession('token123')).toBeNull();
    });

    test('should handle notification errors gracefully', () => {
      const mockResponseWithError = {
        req: { ip: '192.168.1.1', get: () => 'TestAgent/1.0' },
        headersSent: false,
        write: jest.fn().mockImplementation(() => {
          throw new Error('Connection closed');
        })
      };
      
      sessionManager.registerSession('token123', 'client1', 'stream1', mockResponseWithError);
      
      // Should not throw error even if notification fails
      expect(() => {
        sessionManager.notifySession('token123', 'testEvent', { message: 'test' });
      }).not.toThrow();
    });
  });
});