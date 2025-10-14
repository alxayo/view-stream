/**
 * Centralized error handling system for the HLS Streaming Server
 * Provides standardized error response formats and comprehensive error handling
 */

class ErrorHandler {
  constructor() {
    this.errorTypes = {
      AUTHENTICATION_ERROR: 'AUTHENTICATION_ERROR',
      AUTHORIZATION_ERROR: 'AUTHORIZATION_ERROR',
      VALIDATION_ERROR: 'VALIDATION_ERROR',
      NOT_FOUND_ERROR: 'NOT_FOUND_ERROR',
      CONCURRENT_USAGE_ERROR: 'CONCURRENT_USAGE_ERROR',
      FILE_SYSTEM_ERROR: 'FILE_SYSTEM_ERROR',
      NETWORK_ERROR: 'NETWORK_ERROR',
      INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
      TOKEN_SERVICE_ERROR: 'TOKEN_SERVICE_ERROR',
      SESSION_MANAGEMENT_ERROR: 'SESSION_MANAGEMENT_ERROR',
      STREAMING_ERROR: 'STREAMING_ERROR'
    };

    this.httpStatusCodes = {
      [this.errorTypes.AUTHENTICATION_ERROR]: 401,
      [this.errorTypes.AUTHORIZATION_ERROR]: 403,
      [this.errorTypes.VALIDATION_ERROR]: 400,
      [this.errorTypes.NOT_FOUND_ERROR]: 404,
      [this.errorTypes.CONCURRENT_USAGE_ERROR]: 409,
      [this.errorTypes.FILE_SYSTEM_ERROR]: 500,
      [this.errorTypes.NETWORK_ERROR]: 503,
      [this.errorTypes.INTERNAL_SERVER_ERROR]: 500,
      [this.errorTypes.TOKEN_SERVICE_ERROR]: 500,
      [this.errorTypes.SESSION_MANAGEMENT_ERROR]: 500,
      [this.errorTypes.STREAMING_ERROR]: 500
    };
  }

  /**
   * Create a standardized error object
   * @param {string} type - Error type from errorTypes
   * @param {string} message - Human-readable error message
   * @param {object} details - Additional error details
   * @param {Error} originalError - Original error object if available
   * @returns {object} Standardized error object
   */
  createError(type, message, details = {}, originalError = null) {
    const error = {
      type,
      message,
      timestamp: new Date().toISOString(),
      details,
      statusCode: this.httpStatusCodes[type] || 500
    };

    if (originalError) {
      error.originalError = {
        name: originalError.name,
        message: originalError.message,
        stack: process.env.NODE_ENV === 'development' ? originalError.stack : undefined
      };
    }

    return error;
  }

  /**
   * Send standardized error response
   * @param {object} res - Express response object
   * @param {object} error - Error object from createError
   */
  sendErrorResponse(res, error) {
    if (res.headersSent) {
      return;
    }

    const response = {
      success: false,
      error: error.type,
      message: error.message,
      timestamp: error.timestamp
    };

    // Include details in development mode or for client errors
    if (process.env.NODE_ENV === 'development' || error.statusCode < 500) {
      response.details = error.details;
    }

    // Include original error in development mode
    if (process.env.NODE_ENV === 'development' && error.originalError) {
      response.originalError = error.originalError;
    }

    res.status(error.statusCode).json(response);
  }

  /**
   * Create Express error handling middleware
   * @returns {function} Express error middleware
   */
  createExpressErrorHandler() {
    return (err, req, res, next) => {
      // If response already sent, delegate to default Express error handler
      if (res.headersSent) {
        return next(err);
      }

      let error;

      // Handle different types of errors
      if (err.type && this.errorTypes[err.type]) {
        // Already a standardized error
        error = err;
      } else if (err.name === 'ValidationError') {
        error = this.createError(
          this.errorTypes.VALIDATION_ERROR,
          'Request validation failed',
          { validationErrors: err.details || [] },
          err
        );
      } else if (err.code === 'ENOENT') {
        error = this.createError(
          this.errorTypes.FILE_SYSTEM_ERROR,
          'File not found',
          { path: err.path },
          err
        );
      } else if (err.code === 'EACCES') {
        error = this.createError(
          this.errorTypes.FILE_SYSTEM_ERROR,
          'File access denied',
          { path: err.path },
          err
        );
      } else if (err.name === 'SyntaxError' && err.message.includes('JSON')) {
        error = this.createError(
          this.errorTypes.VALIDATION_ERROR,
          'Invalid JSON format',
          {},
          err
        );
      } else {
        // Generic internal server error
        error = this.createError(
          this.errorTypes.INTERNAL_SERVER_ERROR,
          'An unexpected error occurred',
          {},
          err
        );
      }

      // Log error for monitoring
      this.logError(error, req);

      // Send error response
      this.sendErrorResponse(res, error);
    };
  }

  /**
   * Log error with context information
   * @param {object} error - Error object
   * @param {object} req - Express request object
   */
  logError(error, req = null) {
    const logEntry = {
      type: error.type,
      message: error.message,
      statusCode: error.statusCode,
      details: error.details
    };

    if (req) {
      logEntry.request = {
        method: req.method,
        url: req.url,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        token: req.auth?.token ? `${req.auth.token.substring(0, 8)}...` : undefined
      };
    }

    if (error.originalError) {
      logEntry.originalError = error.originalError;
    }

    // Use logger if available, otherwise fall back to console
    if (this.logger) {
      if (error.statusCode >= 500) {
        this.logger.error(`${error.type}: ${error.message}`, logEntry);
      } else if (error.statusCode >= 400) {
        this.logger.warn(`${error.type}: ${error.message}`, logEntry);
      } else {
        this.logger.info(`${error.type}: ${error.message}`, logEntry);
      }
    } else {
      // Fallback to console logging
      if (error.statusCode >= 500) {
        console.error('Server Error:', JSON.stringify(logEntry, null, 2));
      } else if (error.statusCode >= 400) {
        console.warn('Client Error:', JSON.stringify(logEntry, null, 2));
      } else {
        console.info('Error:', JSON.stringify(logEntry, null, 2));
      }
    }
  }

  /**
   * Set logger instance for error logging
   * @param {Logger} logger - Logger instance
   */
  setLogger(logger) {
    this.logger = logger;
  }

  /**
   * Wrap async functions with error handling
   * @param {function} fn - Async function to wrap
   * @returns {function} Wrapped function
   */
  wrapAsync(fn) {
    return (req, res, next) => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  }

  /**
   * Create authentication error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @returns {object} Error object
   */
  createAuthenticationError(message, details = {}) {
    return this.createError(this.errorTypes.AUTHENTICATION_ERROR, message, details);
  }

  /**
   * Create authorization error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @returns {object} Error object
   */
  createAuthorizationError(message, details = {}) {
    return this.createError(this.errorTypes.AUTHORIZATION_ERROR, message, details);
  }

  /**
   * Create validation error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @returns {object} Error object
   */
  createValidationError(message, details = {}) {
    return this.createError(this.errorTypes.VALIDATION_ERROR, message, details);
  }

  /**
   * Create not found error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @returns {object} Error object
   */
  createNotFoundError(message, details = {}) {
    return this.createError(this.errorTypes.NOT_FOUND_ERROR, message, details);
  }

  /**
   * Create concurrent usage error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @returns {object} Error object
   */
  createConcurrentUsageError(message, details = {}) {
    return this.createError(this.errorTypes.CONCURRENT_USAGE_ERROR, message, details);
  }

  /**
   * Create file system error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @param {Error} originalError - Original error
   * @returns {object} Error object
   */
  createFileSystemError(message, details = {}, originalError = null) {
    return this.createError(this.errorTypes.FILE_SYSTEM_ERROR, message, details, originalError);
  }

  /**
   * Create token service error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @param {Error} originalError - Original error
   * @returns {object} Error object
   */
  createTokenServiceError(message, details = {}, originalError = null) {
    return this.createError(this.errorTypes.TOKEN_SERVICE_ERROR, message, details, originalError);
  }

  /**
   * Create session management error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @param {Error} originalError - Original error
   * @returns {object} Error object
   */
  createSessionManagementError(message, details = {}, originalError = null) {
    return this.createError(this.errorTypes.SESSION_MANAGEMENT_ERROR, message, details, originalError);
  }

  /**
   * Create streaming error
   * @param {string} message - Error message
   * @param {object} details - Additional details
   * @param {Error} originalError - Original error
   * @returns {object} Error object
   */
  createStreamingError(message, details = {}, originalError = null) {
    return this.createError(this.errorTypes.STREAMING_ERROR, message, details, originalError);
  }

  /**
   * Handle token validation errors
   * @param {object} validationResult - Token validation result
   * @returns {object} Error object
   */
  handleTokenValidationError(validationResult) {
    if (validationResult.error === 'Token is required') {
      return this.createAuthenticationError('Authentication token is required');
    } else if (validationResult.error === 'Invalid token') {
      return this.createAuthenticationError('Invalid authentication token');
    } else if (validationResult.error === 'Token has expired') {
      return this.createAuthenticationError('Authentication token has expired');
    } else if (validationResult.error === 'Token not authorized for this stream') {
      return this.createAuthorizationError('Token is not authorized to access this stream');
    } else {
      return this.createAuthenticationError(validationResult.error || 'Token validation failed');
    }
  }

  /**
   * Handle file system errors
   * @param {Error} error - File system error
   * @param {string} operation - Operation being performed
   * @param {string} path - File path
   * @returns {object} Error object
   */
  handleFileSystemError(error, operation, path) {
    if (error.code === 'ENOENT') {
      return this.createNotFoundError(`File not found: ${path}`, { operation, path }, error);
    } else if (error.code === 'EACCES') {
      return this.createFileSystemError(`Access denied: ${path}`, { operation, path }, error);
    } else if (error.code === 'EISDIR') {
      return this.createFileSystemError(`Path is a directory: ${path}`, { operation, path }, error);
    } else if (error.code === 'EMFILE' || error.code === 'ENFILE') {
      return this.createFileSystemError('Too many open files', { operation, path }, error);
    } else {
      return this.createFileSystemError(`File system error during ${operation}`, { operation, path }, error);
    }
  }
}

module.exports = ErrorHandler;