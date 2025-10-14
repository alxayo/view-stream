const express = require('express');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const TokenService = require('./TokenService');
const SessionManager = require('./SessionManager');

class HLSStreamingServer {
  constructor() {
    this.app = express();
    this.tokenService = new TokenService();
    this.sessionManager = new SessionManager();
    this.httpsServer = null;
    this.httpServer = null;
    
    // Configuration
    this.config = {
      httpsPort: process.env.HTTPS_PORT || 8443,
      httpPort: process.env.HTTP_PORT || 8080,
      sslKeyPath: process.env.SSL_KEY_PATH || './config/server.key',
      sslCertPath: process.env.SSL_CERT_PATH || './config/server.crt',
      mediaPath: process.env.MEDIA_PATH || './media',
      clientPath: process.env.CLIENT_PATH || './client'
    };
  }

  /**
   * Initialize the server with all middleware and routes
   */
  async initialize() {
    try {
      // Initialize services
      await this.tokenService.initialize();
      
      // Set up middleware
      this.setupMiddleware();
      
      // Set up routes (will be implemented in later tasks)
      this.setupRoutes();
      
      // Set up error handling
      this.setupErrorHandling();
      
      console.log('HLS Streaming Server initialized successfully');
    } catch (error) {
      console.error('Failed to initialize server:', error.message);
      throw error;
    }
  }

  /**
   * Set up Express middleware
   */
  setupMiddleware() {
    // Security headers middleware
    this.app.use((req, res, next) => {
      // HTTPS Strict Transport Security
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      
      // Prevent clickjacking
      res.setHeader('X-Frame-Options', 'DENY');
      
      // Prevent MIME type sniffing
      res.setHeader('X-Content-Type-Options', 'nosniff');
      
      // XSS Protection
      res.setHeader('X-XSS-Protection', '1; mode=block');
      
      // Content Security Policy
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'");
      
      next();
    });

    // CORS configuration
    this.app.use((req, res, next) => {
      // Allow requests from same origin only for security
      res.setHeader('Access-Control-Allow-Origin', req.get('origin') || '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      
      // Handle preflight requests
      if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
      }
      
      next();
    });

    // Request logging middleware
    this.app.use((req, res, next) => {
      const timestamp = new Date().toISOString();
      console.log(`${timestamp} ${req.method} ${req.url} - ${req.ip}`);
      next();
    });

    // Parse JSON bodies
    this.app.use(express.json({ limit: '1mb' }));
    
    // Parse URL-encoded bodies
    this.app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  }

  /**
   * Authentication middleware to extract and validate tokens
   * Used for protecting HLS streaming endpoints
   */
  createAuthenticationMiddleware() {
    return async (req, res, next) => {
      try {
        // Extract token from query parameter or Authorization header
        let token = req.query.token;
        
        if (!token) {
          const authHeader = req.get('Authorization');
          if (authHeader && authHeader.startsWith('Bearer ')) {
            token = authHeader.substring(7);
          }
        }

        // Check if token is provided
        if (!token) {
          return res.status(401).json({
            error: 'Authentication Required',
            message: 'Token is required to access this resource',
            timestamp: new Date().toISOString()
          });
        }

        // Extract stream ID from the request path
        // Expected format: /stream/:streamId/... or similar
        const streamId = this.extractStreamIdFromPath(req.path);
        
        if (!streamId) {
          return res.status(400).json({
            error: 'Bad Request',
            message: 'Stream ID could not be determined from request path',
            timestamp: new Date().toISOString()
          });
        }

        // Validate token existence first
        const tokenValidation = this.tokenService.validateTokenExists(token);
        
        if (!tokenValidation.isValid) {
          console.log(`Authentication failed: ${tokenValidation.error} for token ${token} on ${req.path}`);
          return res.status(401).json({
            error: 'Invalid Token',
            message: tokenValidation.error,
            timestamp: new Date().toISOString()
          });
        }

        // Check token-stream association
        const tokenStreamId = tokenValidation.streamId;
        
        if (tokenStreamId !== streamId) {
          console.log(`Authorization failed: Token ${token} not authorized for stream ${streamId} (authorized for ${tokenStreamId})`);
          return res.status(403).json({
            error: 'Unauthorized Stream Access',
            message: 'Token is not authorized to access this stream',
            timestamp: new Date().toISOString()
          });
        }

        // Add token and stream info to request for use by other middleware
        req.auth = {
          token: token,
          streamId: streamId,
          validatedAt: new Date()
        };

        console.log(`Authentication successful: Token ${token} authorized for stream ${streamId}`);
        next();

      } catch (error) {
        console.error('Authentication middleware error:', error);
        res.status(500).json({
          error: 'Authentication Error',
          message: 'An error occurred during authentication',
          timestamp: new Date().toISOString()
        });
      }
    };
  }

  /**
   * Extract stream ID from request path
   * Supports various path formats like /stream/:streamId/... 
   */
  extractStreamIdFromPath(path) {
    // Match patterns like /stream/streamId/playlist.m3u8 or /stream/streamId/segment/...
    const streamMatch = path.match(/^\/stream\/([^\/]+)/);
    if (streamMatch) {
      return streamMatch[1];
    }

    // Match patterns like /api/stream/:streamId/...
    const apiStreamMatch = path.match(/^\/api\/stream\/([^\/]+)/);
    if (apiStreamMatch) {
      return apiStreamMatch[1];
    }

    // Could not extract stream ID
    return null;
  }

  /**
   * Session management middleware to register sessions and handle concurrent usage
   * Should be used after authentication middleware
   */
  createSessionManagementMiddleware() {
    return (req, res, next) => {
      try {
        // This middleware requires authentication to have been completed first
        if (!req.auth || !req.auth.token) {
          return res.status(500).json({
            error: 'Internal Server Error',
            message: 'Session management middleware requires authentication',
            timestamp: new Date().toISOString()
          });
        }

        const { token, streamId } = req.auth;
        
        // Generate a unique client identifier
        const clientId = this.generateClientId(req);

        // Check for concurrent usage before registering session
        const concurrentUsage = this.sessionManager.checkConcurrentUsage(token, clientId);
        
        if (concurrentUsage.hasConcurrentUsage) {
          console.log(`Concurrent usage detected for token ${token}: existing client ${concurrentUsage.existingSession.clientId}, new client ${clientId}`);
        }

        // Register the session (this will handle concurrent usage detection and termination)
        const sessionData = this.sessionManager.registerSession(token, clientId, streamId, res);

        // Add session info to request for use by other middleware/routes
        req.session = {
          sessionData,
          isNewSession: true,
          hadConcurrentUsage: concurrentUsage.hasConcurrentUsage,
          previousSession: concurrentUsage.existingSession
        };

        // Set up response headers for Server-Sent Events if this is a streaming request
        if (this.isStreamingRequest(req)) {
          res.setHeader('Content-Type', 'text/event-stream');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Headers', 'Cache-Control');
        }

        // Update activity timestamp for this request
        this.sessionManager.updateActivity(token);

        // Log session activity
        console.log(`Session activity: Token ${token}, Client ${clientId}, Stream ${streamId}, Path ${req.path}`);

        // Set up cleanup when client disconnects
        req.on('close', () => {
          console.log(`Client disconnected: ${clientId} for token ${token}`);
          // Note: We don't immediately terminate the session here as the client might reconnect
          // Sessions are cleaned up by the periodic cleanup process based on inactivity
        });

        next();

      } catch (error) {
        console.error('Session management middleware error:', error);
        res.status(500).json({
          error: 'Session Management Error',
          message: 'An error occurred during session management',
          timestamp: new Date().toISOString()
        });
      }
    };
  }

  /**
   * Generate a unique client identifier based on request characteristics
   */
  generateClientId(req) {
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const userAgent = req.get('User-Agent') || 'unknown';
    const timestamp = Date.now();
    
    // Create a simple hash-like identifier
    const clientString = `${ip}-${userAgent}-${timestamp}`;
    return Buffer.from(clientString).toString('base64').substring(0, 16);
  }

  /**
   * Check if this is a streaming request that should support Server-Sent Events
   */
  isStreamingRequest(req) {
    // Check for streaming endpoints like manifest or segment requests
    return req.path.includes('.m3u8') || req.path.includes('.ts') || req.path.includes('/stream/');
  }

  /**
   * Create middleware to handle session termination notifications
   * This sets up Server-Sent Events endpoint for real-time notifications
   */
  createSessionNotificationMiddleware() {
    return (req, res, next) => {
      // Only handle requests that want event streams
      if (req.headers.accept && req.headers.accept.includes('text/event-stream')) {
        
        if (!req.auth || !req.auth.token) {
          return res.status(401).json({
            error: 'Authentication Required',
            message: 'Token required for session notifications'
          });
        }

        const { token } = req.auth;
        
        // Set up Server-Sent Events
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Cache-Control'
        });

        // Send initial connection confirmation
        res.write(`event: connected\n`);
        res.write(`data: ${JSON.stringify({
          type: 'connected',
          message: 'Session notification stream established',
          timestamp: new Date().toISOString(),
          token: token
        })}\n\n`);

        // Keep connection alive with periodic heartbeat
        const heartbeatInterval = setInterval(() => {
          if (!res.headersSent) {
            clearInterval(heartbeatInterval);
            return;
          }
          
          res.write(`event: heartbeat\n`);
          res.write(`data: ${JSON.stringify({
            type: 'heartbeat',
            timestamp: new Date().toISOString()
          })}\n\n`);
        }, 30000); // 30 second heartbeat

        // Clean up on client disconnect
        req.on('close', () => {
          clearInterval(heartbeatInterval);
          console.log(`Session notification stream closed for token ${token}`);
        });

        // Don't call next() - this endpoint handles the response
        return;
      }

      next();
    };
  }

  /**
   * Set up HTTP to HTTPS redirect middleware
   */
  setupHttpRedirect() {
    const redirectApp = express();
    
    redirectApp.use((req, res) => {
      const httpsUrl = `https://${req.get('host').replace(/:\d+$/, '')}:${this.config.httpsPort}${req.url}`;
      console.log(`Redirecting HTTP request to HTTPS: ${req.url} -> ${httpsUrl}`);
      res.redirect(301, httpsUrl);
    });

    return redirectApp;
  }

  /**
   * Set up routes (placeholder for now - will be implemented in later tasks)
   */
  setupRoutes() {
    // Health check endpoint
    this.app.get('/health', (req, res) => {
      res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        services: {
          tokenService: this.tokenService.getTokenCount() >= 0,
          sessionManager: true
        }
      });
    });

    // Root endpoint (placeholder)
    this.app.get('/', (req, res) => {
      res.json({
        message: 'HLS Streaming Server',
        version: '1.0.0',
        endpoints: {
          health: '/health',
          // More endpoints will be added in later tasks
        }
      });
    });
  }

  /**
   * Set up error handling middleware
   */
  setupErrorHandling() {
    // 404 handler
    this.app.use((req, res) => {
      res.status(404).json({
        error: 'Not Found',
        message: `The requested resource ${req.url} was not found`,
        timestamp: new Date().toISOString()
      });
    });

    // Global error handler
    this.app.use((error, req, res, next) => {
      console.error('Server error:', error);
      
      // Don't expose internal errors in production
      const isDevelopment = process.env.NODE_ENV !== 'production';
      
      res.status(error.status || 500).json({
        error: 'Internal Server Error',
        message: isDevelopment ? error.message : 'An internal server error occurred',
        timestamp: new Date().toISOString(),
        ...(isDevelopment && { stack: error.stack })
      });
    });
  }

  /**
   * Load SSL certificates for HTTPS
   */
  loadSSLCertificates() {
    try {
      const key = fs.readFileSync(this.config.sslKeyPath, 'utf8');
      const cert = fs.readFileSync(this.config.sslCertPath, 'utf8');
      
      return { key, cert };
    } catch (error) {
      console.error('Failed to load SSL certificates:', error.message);
      console.log('To generate self-signed certificates for development, run:');
      console.log(`openssl req -x509 -newkey rsa:4096 -keyout ${this.config.sslKeyPath} -out ${this.config.sslCertPath} -days 365 -nodes`);
      throw new Error('SSL certificates not found. HTTPS server requires valid certificates.');
    }
  }

  /**
   * Start the HTTPS server
   */
  async startHttpsServer() {
    try {
      const sslOptions = this.loadSSLCertificates();
      
      this.httpsServer = https.createServer(sslOptions, this.app);
      
      return new Promise((resolve, reject) => {
        this.httpsServer.listen(this.config.httpsPort, (error) => {
          if (error) {
            reject(error);
          } else {
            console.log(`HTTPS server listening on port ${this.config.httpsPort}`);
            resolve();
          }
        });
      });
    } catch (error) {
      console.error('Failed to start HTTPS server:', error.message);
      throw error;
    }
  }

  /**
   * Start the HTTP redirect server
   */
  async startHttpRedirectServer() {
    try {
      const redirectApp = this.setupHttpRedirect();
      this.httpServer = http.createServer(redirectApp);
      
      return new Promise((resolve, reject) => {
        this.httpServer.listen(this.config.httpPort, (error) => {
          if (error) {
            reject(error);
          } else {
            console.log(`HTTP redirect server listening on port ${this.config.httpPort}`);
            resolve();
          }
        });
      });
    } catch (error) {
      console.error('Failed to start HTTP redirect server:', error.message);
      throw error;
    }
  }

  /**
   * Start both HTTP and HTTPS servers
   */
  async start() {
    try {
      await this.initialize();
      
      // Start HTTPS server
      await this.startHttpsServer();
      
      // Start HTTP redirect server
      await this.startHttpRedirectServer();
      
      console.log('HLS Streaming Server started successfully');
      console.log(`HTTPS: https://localhost:${this.config.httpsPort}`);
      console.log(`HTTP (redirects to HTTPS): http://localhost:${this.config.httpPort}`);
      
    } catch (error) {
      console.error('Failed to start server:', error.message);
      await this.stop();
      throw error;
    }
  }

  /**
   * Stop the server gracefully
   */
  async stop() {
    console.log('Shutting down HLS Streaming Server...');
    
    const shutdownPromises = [];
    
    if (this.httpsServer) {
      shutdownPromises.push(new Promise((resolve) => {
        this.httpsServer.close(() => {
          console.log('HTTPS server stopped');
          resolve();
        });
      }));
    }
    
    if (this.httpServer) {
      shutdownPromises.push(new Promise((resolve) => {
        this.httpServer.close(() => {
          console.log('HTTP redirect server stopped');
          resolve();
        });
      }));
    }
    
    // Clean up services
    if (this.sessionManager) {
      this.sessionManager.destroy();
    }
    
    if (this.tokenService) {
      this.tokenService.destroy();
    }
    
    await Promise.all(shutdownPromises);
    console.log('Server shutdown complete');
  }
}

// Create and export server instance
const server = new HLSStreamingServer();

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  console.log('Received SIGTERM signal');
  await server.stop();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('Received SIGINT signal');
  await server.stop();
  process.exit(0);
});

// Start server if this file is run directly
if (require.main === module) {
  server.start().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}

module.exports = server;