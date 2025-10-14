const { EventEmitter } = require('events');
const ErrorHandler = require('./ErrorHandler');
const Logger = require('./Logger');

/**
 * SessionManager handles tracking of active client sessions and prevents concurrent token usage
 */
class SessionManager extends EventEmitter {
  constructor() {
    super();
    this.sessions = new Map(); // token -> session data
    this.sessionTimeoutMs = 30 * 60 * 1000; // 30 minutes default timeout
    this.cleanupIntervalMs = 5 * 60 * 1000; // 5 minutes cleanup interval
    this.errorHandler = new ErrorHandler();
    this.logger = new Logger({ logLevel: process.env.LOG_LEVEL || 'info' });
    
    // Start periodic cleanup with error handling
    this.cleanupInterval = setInterval(() => {
      try {
        this.cleanupExpiredSessions();
      } catch (error) {
        const cleanupError = this.errorHandler.createSessionManagementError(
          'Error during session cleanup',
          {},
          error
        );
        this.errorHandler.logError(cleanupError);
      }
    }, this.cleanupIntervalMs);
  }

  /**
   * Register a new session for a token, handling concurrent usage detection
   * @param {string} token - The authentication token
   * @param {string} clientId - Unique client identifier
   * @param {string} streamId - Stream being accessed
   * @param {object} response - HTTP response object for notifications
   * @returns {object} Session data
   */
  registerSession(token, clientId, streamId, response) {
    try {
      // Validate input parameters
      if (!token || typeof token !== 'string') {
        throw this.errorHandler.createValidationError('Token is required and must be a string');
      }
      if (!clientId || typeof clientId !== 'string') {
        throw this.errorHandler.createValidationError('Client ID is required and must be a string');
      }
      if (!streamId || typeof streamId !== 'string') {
        throw this.errorHandler.createValidationError('Stream ID is required and must be a string');
      }
      if (!response || typeof response !== 'object') {
        throw this.errorHandler.createValidationError('Response object is required');
      }

      const now = new Date();
      
      // Check for existing session with same token (concurrent usage detection)
      const existingSession = this.sessions.get(token);
      if (existingSession) {
        try {
          // Notify the previous client about session conflict
          this.notifySessionConflict(existingSession, 'Token is being used by another client');
        } catch (notifyError) {
          // Log notification error but don't fail session registration
          console.warn('Failed to notify previous client of session conflict:', notifyError.message);
        }
        
        // Terminate the previous session
        this.terminateSession(token, 'Concurrent usage detected - new client connected');
        
        this.emit('concurrentUsageDetected', {
          token,
          previousClientId: existingSession.clientId,
          newClientId: clientId,
          streamId,
          detectedAt: now
        });
      }
      
      const sessionData = {
        token,
        clientId,
        streamId,
        connectedAt: now,
        lastActivity: now,
        ipAddress: response.req?.ip || 'unknown',
        userAgent: response.req?.get('User-Agent') || 'unknown',
        response
      };

      this.sessions.set(token, sessionData);
      
      this.logger.logSessionEvent('session_registered', {
        token: token.substring(0, 8) + '...',
        clientId,
        streamId,
        connectedAt: now,
        replacedExisting: !!existingSession,
        ipAddress: sessionData.ipAddress
      });

      this.emit('sessionRegistered', {
        token,
        clientId,
        streamId,
        connectedAt: now,
        replacedExisting: !!existingSession
      });

      return sessionData;
    } catch (error) {
      if (error.type) {
        // Already a standardized error
        throw error;
      }
      
      const sessionError = this.errorHandler.createSessionManagementError(
        'Failed to register session',
        { token: token?.substring(0, 8) + '...', clientId, streamId },
        error
      );
      throw sessionError;
    }
  }

  /**
   * Look up an existing session by token
   * @param {string} token - The authentication token
   * @returns {object|null} Session data or null if not found
   */
  getSession(token) {
    return this.sessions.get(token) || null;
  }

  /**
   * Update the last activity timestamp for a session
   * @param {string} token - The authentication token
   */
  updateActivity(token) {
    const session = this.sessions.get(token);
    if (session) {
      session.lastActivity = new Date();
    }
  }

  /**
   * Check if a token is currently in use
   * @param {string} token - The authentication token
   * @returns {boolean} True if token has an active session
   */
  isTokenInUse(token) {
    return this.sessions.has(token);
  }

  /**
   * Terminate a session for a specific token
   * @param {string} token - The authentication token
   * @param {string} reason - Reason for termination
   * @returns {boolean} True if session was terminated, false if not found
   */
  terminateSession(token, reason = 'Session terminated') {
    const session = this.sessions.get(token);
    if (!session) {
      return false;
    }

    // Remove from active sessions
    this.sessions.delete(token);

    this.logger.logSessionEvent('session_terminated', {
      token: token.substring(0, 8) + '...',
      clientId: session.clientId,
      streamId: session.streamId,
      reason,
      terminatedAt: new Date(),
      ipAddress: session.ipAddress
    });

    this.emit('sessionTerminated', {
      token,
      clientId: session.clientId,
      streamId: session.streamId,
      reason,
      terminatedAt: new Date()
    });

    return true;
  }

  /**
   * Get all active sessions
   * @returns {Array} Array of session data objects
   */
  getAllSessions() {
    return Array.from(this.sessions.values());
  }

  /**
   * Get sessions for a specific stream
   * @param {string} streamId - The stream identifier
   * @returns {Array} Array of session data objects for the stream
   */
  getSessionsForStream(streamId) {
    return Array.from(this.sessions.values())
      .filter(session => session.streamId === streamId);
  }

  /**
   * Clean up expired sessions based on last activity
   */
  cleanupExpiredSessions() {
    const now = new Date();
    const expiredTokens = [];

    for (const [token, session] of this.sessions.entries()) {
      const timeSinceActivity = now - session.lastActivity;
      if (timeSinceActivity > this.sessionTimeoutMs) {
        expiredTokens.push(token);
      }
    }

    expiredTokens.forEach(token => {
      this.terminateSession(token, 'Session expired due to inactivity');
    });

    if (expiredTokens.length > 0) {
      this.logger.logSessionEvent('sessions_expired', {
        count: expiredTokens.length,
        cleanedAt: now
      });

      this.emit('sessionsExpired', {
        count: expiredTokens.length,
        tokens: expiredTokens,
        cleanedAt: now
      });
    }
  }

  /**
   * Get session statistics
   * @returns {object} Statistics about active sessions
   */
  getStats() {
    const sessions = this.getAllSessions();
    const streamCounts = {};
    
    sessions.forEach(session => {
      streamCounts[session.streamId] = (streamCounts[session.streamId] || 0) + 1;
    });

    return {
      totalSessions: sessions.length,
      sessionsByStream: streamCounts,
      oldestSession: sessions.length > 0 ? 
        Math.min(...sessions.map(s => s.connectedAt.getTime())) : null
    };
  }

  /**
   * Set session timeout duration
   * @param {number} timeoutMs - Timeout in milliseconds
   */
  setSessionTimeout(timeoutMs) {
    this.sessionTimeoutMs = timeoutMs;
  }

  /**
   * Notify a client about session conflict
   * @param {object} session - The session to notify
   * @param {string} message - Notification message
   */
  notifySessionConflict(session, message) {
    try {
      if (!session || typeof session !== 'object') {
        throw new Error('Invalid session object');
      }
      
      if (!session.response) {
        throw new Error('Session response object not available');
      }
      
      if (session.response.headersSent) {
        throw new Error('Response headers already sent');
      }

      // Send Server-Sent Event notification
      session.response.write(`event: sessionConflict\n`);
      session.response.write(`data: ${JSON.stringify({
        type: 'sessionConflict',
        message,
        timestamp: new Date().toISOString(),
        token: session.token,
        clientId: session.clientId
      })}\n\n`);
    } catch (error) {
      // Log error but don't throw - notification is best effort
      const notifyError = this.errorHandler.createSessionManagementError(
        'Failed to notify client of session conflict',
        { 
          sessionToken: session?.token?.substring(0, 8) + '...',
          clientId: session?.clientId,
          message 
        },
        error
      );
      this.errorHandler.logError(notifyError);
    }
  }

  /**
   * Send notification to a specific session
   * @param {string} token - The authentication token
   * @param {string} eventType - Type of event
   * @param {object} data - Event data
   * @returns {boolean} True if notification was sent successfully
   */
  notifySession(token, eventType, data) {
    const session = this.sessions.get(token);
    if (!session) {
      return false;
    }

    try {
      if (session.response && !session.response.headersSent) {
        session.response.write(`event: ${eventType}\n`);
        session.response.write(`data: ${JSON.stringify({
          type: eventType,
          timestamp: new Date().toISOString(),
          token: session.token,
          clientId: session.clientId,
          ...data
        })}\n\n`);
        return true;
      }
    } catch (error) {
      console.error(`Failed to send ${eventType} notification:`, error.message);
    }
    
    return false;
  }

  /**
   * Broadcast notification to all sessions for a specific stream
   * @param {string} streamId - The stream identifier
   * @param {string} eventType - Type of event
   * @param {object} data - Event data
   * @returns {number} Number of clients notified
   */
  broadcastToStream(streamId, eventType, data) {
    const streamSessions = this.getSessionsForStream(streamId);
    let notifiedCount = 0;

    streamSessions.forEach(session => {
      if (this.notifySession(session.token, eventType, data)) {
        notifiedCount++;
      }
    });

    return notifiedCount;
  }

  /**
   * Check for concurrent usage of a token by different clients
   * @param {string} token - The authentication token
   * @param {string} currentClientId - Current client attempting to use token
   * @returns {object} Concurrent usage information
   */
  checkConcurrentUsage(token, currentClientId) {
    const existingSession = this.sessions.get(token);
    
    if (!existingSession) {
      return { hasConcurrentUsage: false };
    }

    const hasConcurrentUsage = existingSession.clientId !== currentClientId;
    
    return {
      hasConcurrentUsage,
      existingSession: hasConcurrentUsage ? {
        clientId: existingSession.clientId,
        connectedAt: existingSession.connectedAt,
        lastActivity: existingSession.lastActivity,
        ipAddress: existingSession.ipAddress
      } : null
    };
  }

  /**
   * Force terminate all sessions for a specific token
   * @param {string} token - The authentication token
   * @param {string} reason - Reason for termination
   * @returns {boolean} True if any sessions were terminated
   */
  forceTerminateToken(token, reason = 'Token access revoked') {
    const session = this.sessions.get(token);
    if (!session) {
      return false;
    }

    // Notify client before termination
    this.notifySession(token, 'sessionTerminated', { reason });
    
    // Terminate the session
    return this.terminateSession(token, reason);
  }

  /**
   * Get concurrent usage statistics
   * @returns {object} Statistics about concurrent usage attempts
   */
  getConcurrentUsageStats() {
    // This would typically be tracked over time in a production system
    // For now, return current session state
    const sessions = this.getAllSessions();
    const tokenCounts = {};
    
    sessions.forEach(session => {
      tokenCounts[session.token] = (tokenCounts[session.token] || 0) + 1;
    });

    const concurrentTokens = Object.entries(tokenCounts)
      .filter(([token, count]) => count > 1)
      .map(([token, count]) => ({ token, count }));

    return {
      totalConcurrentTokens: concurrentTokens.length,
      concurrentTokenDetails: concurrentTokens
    };
  }

  /**
   * Cleanup resources and stop intervals
   */
  destroy() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    
    // Notify all clients about server shutdown
    const activeTokens = Array.from(this.sessions.keys());
    activeTokens.forEach(token => {
      this.notifySession(token, 'serverShutdown', { 
        message: 'Server is shutting down' 
      });
    });

    // Small delay to allow notifications to be sent
    setTimeout(() => {
      // Terminate all active sessions
      activeTokens.forEach(token => {
        this.terminateSession(token, 'Server shutdown');
      });
    }, 100);

    this.removeAllListeners();
  }
}

module.exports = SessionManager;