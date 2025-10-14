/**
 * Structured logging system for the HLS Streaming Server
 * Provides different log levels and structured logging for various events
 */

class Logger {
  constructor(options = {}) {
    this.logLevel = options.logLevel || process.env.LOG_LEVEL || 'info';
    this.enableConsole = options.enableConsole !== false;
    this.enableFile = options.enableFile || false;
    this.logFilePath = options.logFilePath || './logs/server.log';
    this.maxLogFileSize = options.maxLogFileSize || 10 * 1024 * 1024; // 10MB
    this.maxLogFiles = options.maxLogFiles || 5;
    
    this.logLevels = {
      error: 0,
      warn: 1,
      info: 2,
      debug: 3,
      trace: 4
    };

    this.currentLogLevel = this.logLevels[this.logLevel] || this.logLevels.info;
    
    // Initialize file logging if enabled
    if (this.enableFile) {
      this.initializeFileLogging();
    }
  }

  /**
   * Initialize file logging system
   */
  initializeFileLogging() {
    const fs = require('fs');
    const path = require('path');
    
    try {
      // Create logs directory if it doesn't exist
      const logDir = path.dirname(this.logFilePath);
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }
    } catch (error) {
      console.error('Failed to initialize file logging:', error.message);
      this.enableFile = false;
    }
  }

  /**
   * Check if a log level should be logged
   * @param {string} level - Log level to check
   * @returns {boolean} True if should log
   */
  shouldLog(level) {
    const levelValue = this.logLevels[level];
    return levelValue !== undefined && levelValue <= this.currentLogLevel;
  }

  /**
   * Create a structured log entry
   * @param {string} level - Log level
   * @param {string} message - Log message
   * @param {object} metadata - Additional metadata
   * @returns {object} Structured log entry
   */
  createLogEntry(level, message, metadata = {}) {
    return {
      timestamp: new Date().toISOString(),
      level: level.toUpperCase(),
      message,
      ...metadata,
      pid: process.pid,
      hostname: require('os').hostname()
    };
  }

  /**
   * Write log entry to console
   * @param {object} logEntry - Log entry object
   */
  writeToConsole(logEntry) {
    if (!this.enableConsole) return;

    const { timestamp, level, message, ...metadata } = logEntry;
    const metadataStr = Object.keys(metadata).length > 0 ? 
      ` ${JSON.stringify(metadata)}` : '';
    
    const logLine = `${timestamp} [${level}] ${message}${metadataStr}`;
    
    // Use appropriate console method based on level
    switch (level.toLowerCase()) {
      case 'error':
        console.error(logLine);
        break;
      case 'warn':
        console.warn(logLine);
        break;
      case 'debug':
      case 'trace':
        console.debug(logLine);
        break;
      default:
        console.log(logLine);
    }
  }

  /**
   * Write log entry to file
   * @param {object} logEntry - Log entry object
   */
  writeToFile(logEntry) {
    if (!this.enableFile) return;

    const fs = require('fs');
    
    try {
      // Check file size and rotate if necessary
      this.rotateLogFileIfNeeded();
      
      const logLine = JSON.stringify(logEntry) + '\n';
      fs.appendFileSync(this.logFilePath, logLine);
    } catch (error) {
      console.error('Failed to write to log file:', error.message);
    }
  }

  /**
   * Rotate log file if it exceeds maximum size
   */
  rotateLogFileIfNeeded() {
    const fs = require('fs');
    const path = require('path');
    
    try {
      if (!fs.existsSync(this.logFilePath)) {
        return;
      }

      const stats = fs.statSync(this.logFilePath);
      if (stats.size < this.maxLogFileSize) {
        return;
      }

      // Rotate existing log files
      const logDir = path.dirname(this.logFilePath);
      const logName = path.basename(this.logFilePath, path.extname(this.logFilePath));
      const logExt = path.extname(this.logFilePath);

      // Move existing rotated files
      for (let i = this.maxLogFiles - 1; i > 0; i--) {
        const oldFile = path.join(logDir, `${logName}.${i}${logExt}`);
        const newFile = path.join(logDir, `${logName}.${i + 1}${logExt}`);
        
        if (fs.existsSync(oldFile)) {
          if (i === this.maxLogFiles - 1) {
            // Delete the oldest file
            fs.unlinkSync(oldFile);
          } else {
            fs.renameSync(oldFile, newFile);
          }
        }
      }

      // Move current log file to .1
      const rotatedFile = path.join(logDir, `${logName}.1${logExt}`);
      fs.renameSync(this.logFilePath, rotatedFile);
      
    } catch (error) {
      console.error('Failed to rotate log file:', error.message);
    }
  }

  /**
   * Log a message at the specified level
   * @param {string} level - Log level
   * @param {string} message - Log message
   * @param {object} metadata - Additional metadata
   */
  log(level, message, metadata = {}) {
    if (!this.shouldLog(level)) {
      return;
    }

    const logEntry = this.createLogEntry(level, message, metadata);
    
    this.writeToConsole(logEntry);
    this.writeToFile(logEntry);
  }

  /**
   * Log error message
   * @param {string} message - Error message
   * @param {object} metadata - Additional metadata
   */
  error(message, metadata = {}) {
    this.log('error', message, metadata);
  }

  /**
   * Log warning message
   * @param {string} message - Warning message
   * @param {object} metadata - Additional metadata
   */
  warn(message, metadata = {}) {
    this.log('warn', message, metadata);
  }

  /**
   * Log info message
   * @param {string} message - Info message
   * @param {object} metadata - Additional metadata
   */
  info(message, metadata = {}) {
    this.log('info', message, metadata);
  }

  /**
   * Log debug message
   * @param {string} message - Debug message
   * @param {object} metadata - Additional metadata
   */
  debug(message, metadata = {}) {
    this.log('debug', message, metadata);
  }

  /**
   * Log trace message
   * @param {string} message - Trace message
   * @param {object} metadata - Additional metadata
   */
  trace(message, metadata = {}) {
    this.log('trace', message, metadata);
  }

  /**
   * Log authentication events
   * @param {string} event - Authentication event type
   * @param {object} details - Event details
   */
  logAuthEvent(event, details = {}) {
    this.info(`Authentication: ${event}`, {
      category: 'authentication',
      event,
      ...details
    });
  }

  /**
   * Log session management events
   * @param {string} event - Session event type
   * @param {object} details - Event details
   */
  logSessionEvent(event, details = {}) {
    this.info(`Session: ${event}`, {
      category: 'session',
      event,
      ...details
    });
  }

  /**
   * Log streaming activity
   * @param {string} event - Streaming event type
   * @param {object} details - Event details
   */
  logStreamingEvent(event, details = {}) {
    this.info(`Streaming: ${event}`, {
      category: 'streaming',
      event,
      ...details
    });
  }

  /**
   * Log token service events
   * @param {string} event - Token service event type
   * @param {object} details - Event details
   */
  logTokenEvent(event, details = {}) {
    this.info(`Token: ${event}`, {
      category: 'token',
      event,
      ...details
    });
  }

  /**
   * Log HTTP request
   * @param {object} req - Express request object
   * @param {object} res - Express response object
   * @param {number} responseTime - Response time in milliseconds
   */
  logHttpRequest(req, res, responseTime) {
    const metadata = {
      category: 'http',
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      responseTime: `${responseTime}ms`,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      contentLength: res.get('Content-Length'),
      referer: req.get('Referer')
    };

    // Add token info if available (masked for security)
    if (req.auth && req.auth.token) {
      metadata.token = req.auth.token.substring(0, 8) + '...';
      metadata.streamId = req.auth.streamId;
    }

    const level = res.statusCode >= 500 ? 'error' : 
                  res.statusCode >= 400 ? 'warn' : 'info';
    
    this.log(level, `${req.method} ${req.url} ${res.statusCode}`, metadata);
  }

  /**
   * Log security events
   * @param {string} event - Security event type
   * @param {object} details - Event details
   */
  logSecurityEvent(event, details = {}) {
    this.warn(`Security: ${event}`, {
      category: 'security',
      event,
      ...details
    });
  }

  /**
   * Log performance metrics
   * @param {string} metric - Metric name
   * @param {number} value - Metric value
   * @param {object} details - Additional details
   */
  logPerformanceMetric(metric, value, details = {}) {
    this.info(`Performance: ${metric}`, {
      category: 'performance',
      metric,
      value,
      ...details
    });
  }

  /**
   * Log system events
   * @param {string} event - System event type
   * @param {object} details - Event details
   */
  logSystemEvent(event, details = {}) {
    this.info(`System: ${event}`, {
      category: 'system',
      event,
      ...details
    });
  }

  /**
   * Create HTTP request logging middleware
   * @returns {function} Express middleware function
   */
  createHttpLoggingMiddleware() {
    return (req, res, next) => {
      const startTime = Date.now();
      
      // Override res.end to capture response time
      const originalEnd = res.end;
      res.end = (...args) => {
        const responseTime = Date.now() - startTime;
        this.logHttpRequest(req, res, responseTime);
        originalEnd.apply(res, args);
      };
      
      next();
    };
  }

  /**
   * Get current log statistics
   * @returns {object} Log statistics
   */
  getStats() {
    return {
      logLevel: this.logLevel,
      currentLogLevel: this.currentLogLevel,
      enableConsole: this.enableConsole,
      enableFile: this.enableFile,
      logFilePath: this.logFilePath,
      maxLogFileSize: this.maxLogFileSize,
      maxLogFiles: this.maxLogFiles
    };
  }

  /**
   * Set log level
   * @param {string} level - New log level
   */
  setLogLevel(level) {
    if (this.logLevels[level] !== undefined) {
      this.logLevel = level;
      this.currentLogLevel = this.logLevels[level];
      this.info('Log level changed', { newLevel: level });
    } else {
      this.warn('Invalid log level', { requestedLevel: level, validLevels: Object.keys(this.logLevels) });
    }
  }
}

module.exports = Logger;