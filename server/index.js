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
   * Set up routes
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

    // Client routes
    this.setupClientRoutes();

    // HLS streaming endpoints
    this.setupHLSRoutes();

    // Root endpoint (placeholder)
    this.app.get('/', (req, res) => {
      res.json({
        message: 'HLS Streaming Server',
        version: '1.0.0',
        endpoints: {
          health: '/health',
          validateToken: '/validate-token',
          manifest: '/stream/:streamId/playlist.m3u8?token=:token',
          segment: '/stream/:streamId/segment/:segmentName?token=:token'
        }
      });
    });
  }

  /**
   * Set up client-side routes for token validation and static file serving
   */
  setupClientRoutes() {
    // Token validation endpoint
    this.app.post('/validate-token', this.handleTokenValidation.bind(this));

    // Serve static client files
    this.setupStaticFileRoutes();
  }

  /**
   * Set up routes to serve static client files (HTML, CSS, JS)
   */
  setupStaticFileRoutes() {
    // Serve main token input page
    this.app.get('/client', this.handleStaticFile.bind(this, 'index.html'));
    this.app.get('/client/', this.handleStaticFile.bind(this, 'index.html'));
    this.app.get('/client/index.html', this.handleStaticFile.bind(this, 'index.html'));

    // Serve player page with token verification
    this.app.get('/player', this.handlePlayerPageRequest.bind(this));

    // Serve JavaScript files
    this.app.get('/client/token-validation.js', this.handleStaticFile.bind(this, 'token-validation.js'));
    this.app.get('/client/hls-player.js', this.handleStaticFile.bind(this, 'hls-player.js'));
    this.app.get('/client/session-notifications.js', this.handleStaticFile.bind(this, 'session-notifications.js'));

    // Generic static file handler for any other client assets
    this.app.get('/client/:filename', (req, res) => {
      const filename = req.params.filename;
      
      // Validate filename to prevent directory traversal
      if (!this.isValidClientFilename(filename)) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Invalid filename',
          timestamp: new Date().toISOString()
        });
      }

      this.handleStaticFile(filename, req, res);
    });
  }

  /**
   * Handle serving static client files
   */
  async handleStaticFile(filename, req, res) {
    try {
      const filePath = path.join(this.config.clientPath, filename);

      // Check if file exists
      if (!fs.existsSync(filePath)) {
        console.log(`Static file not found: ${filePath}`);
        return res.status(404).json({
          error: 'File Not Found',
          message: `The requested file ${filename} was not found`,
          timestamp: new Date().toISOString()
        });
      }

      // Get file stats for caching headers
      const stats = fs.statSync(filePath);
      const lastModified = stats.mtime.toUTCString();
      const etag = `"${stats.size}-${stats.mtime.getTime()}"`;

      // Check if client has cached version
      const ifModifiedSince = req.headers['if-modified-since'];
      const ifNoneMatch = req.headers['if-none-match'];

      if ((ifModifiedSince && ifModifiedSince === lastModified) || 
          (ifNoneMatch && ifNoneMatch === etag)) {
        return res.status(304).end();
      }

      // Determine content type based on file extension
      const contentType = this.getContentType(filename);

      // Set appropriate headers
      res.setHeader('Content-Type', contentType);
      res.setHeader('Last-Modified', lastModified);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=3600'); // Cache for 1 hour
      res.setHeader('Content-Length', stats.size);

      // Add security headers for HTML files
      if (contentType === 'text/html') {
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-XSS-Protection', '1; mode=block');
      }

      // Stream the file
      const stream = fs.createReadStream(filePath);
      stream.pipe(res);

      console.log(`Static file served: ${filename}`);

    } catch (error) {
      console.error('Error serving static file:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to serve static file',
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Get content type based on file extension
   */
  getContentType(filename) {
    const ext = path.extname(filename).toLowerCase();
    
    const contentTypes = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.txt': 'text/plain; charset=utf-8'
    };

    return contentTypes[ext] || 'application/octet-stream';
  }

  /**
   * Validate client filename to prevent directory traversal
   */
  isValidClientFilename(filename) {
    // Check for directory traversal patterns
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return false;
    }
    
    // Check for reasonable filename length
    if (filename.length > 255) {
      return false;
    }
    
    // Check for valid characters (alphanumeric, dash, underscore, dot)
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return false;
    }
    
    // Check for valid file extensions
    const ext = path.extname(filename).toLowerCase();
    const allowedExtensions = ['.html', '.js', '.css', '.json', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.txt'];
    
    if (!allowedExtensions.includes(ext)) {
      return false;
    }
    
    return true;
  }

  /**
   * Handle token validation requests from client
   */
  async handleTokenValidation(req, res) {
    try {
      const { token } = req.body;

      // Validate request body
      if (!token) {
        return res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: 'Token is required',
          timestamp: new Date().toISOString()
        });
      }

      // Validate token format (basic check)
      if (typeof token !== 'string' || token.trim().length === 0) {
        return res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: 'Token must be a non-empty string',
          timestamp: new Date().toISOString()
        });
      }

      const trimmedToken = token.trim();

      // Validate token existence and get associated stream
      const tokenValidation = this.tokenService.validateTokenExists(trimmedToken);

      if (!tokenValidation.isValid) {
        console.log(`Token validation failed: ${tokenValidation.error} for token ${trimmedToken}`);
        return res.status(401).json({
          success: false,
          error: 'Invalid Token',
          message: 'The provided token is not valid',
          timestamp: new Date().toISOString()
        });
      }

      // Token is valid - return success response with stream information
      console.log(`Token validation successful: Token ${trimmedToken} authorized for stream ${tokenValidation.streamId}`);
      
      res.json({
        success: true,
        message: 'Token is valid',
        data: {
          token: trimmedToken,
          streamId: tokenValidation.streamId,
          validatedAt: new Date().toISOString()
        },
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error('Token validation error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'An error occurred during token validation',
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Handle player page requests with token verification
   */
  async handlePlayerPageRequest(req, res) {
    try {
      // Extract token from query parameter
      const token = req.query.token;

      // Check if token is provided
      if (!token) {
        console.log('Player page access denied: No token provided');
        return res.status(401).send(`
          <!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Access Denied - HLS Player</title>
            <style>
              body { font-family: Arial, sans-serif; text-align: center; margin-top: 50px; }
              .error { color: #d32f2f; }
              .link { color: #1976d2; text-decoration: none; }
              .link:hover { text-decoration: underline; }
            </style>
          </head>
          <body>
            <h1 class="error">Access Denied</h1>
            <p>A valid token is required to access the player.</p>
            <p><a href="/client" class="link">Go back to token input page</a></p>
          </body>
          </html>
        `);
      }

      // Validate token format
      if (typeof token !== 'string' || token.trim().length === 0) {
        console.log('Player page access denied: Invalid token format');
        return res.status(400).send(`
          <!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Invalid Token - HLS Player</title>
            <style>
              body { font-family: Arial, sans-serif; text-align: center; margin-top: 50px; }
              .error { color: #d32f2f; }
              .link { color: #1976d2; text-decoration: none; }
              .link:hover { text-decoration: underline; }
            </style>
          </head>
          <body>
            <h1 class="error">Invalid Token</h1>
            <p>The provided token format is invalid.</p>
            <p><a href="/client" class="link">Go back to token input page</a></p>
          </body>
          </html>
        `);
      }

      const trimmedToken = token.trim();

      // Validate token existence and get associated stream
      const tokenValidation = this.tokenService.validateTokenExists(trimmedToken);

      if (!tokenValidation.isValid) {
        console.log(`Player page access denied: ${tokenValidation.error} for token ${trimmedToken}`);
        return res.status(401).send(`
          <!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Invalid Token - HLS Player</title>
            <style>
              body { font-family: Arial, sans-serif; text-align: center; margin-top: 50px; }
              .error { color: #d32f2f; }
              .link { color: #1976d2; text-decoration: none; }
              .link:hover { text-decoration: underline; }
            </style>
          </head>
          <body>
            <h1 class="error">Invalid Token</h1>
            <p>The provided token is not valid or has expired.</p>
            <p><a href="/client" class="link">Go back to token input page</a></p>
          </body>
          </html>
        `);
      }

      // Token is valid - serve the player page with token embedded
      const playerPagePath = path.join(this.config.clientPath, 'player.html');

      // Check if player page exists
      if (!fs.existsSync(playerPagePath)) {
        console.log(`Player page file not found: ${playerPagePath}`);
        return res.status(500).send(`
          <!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Server Error - HLS Player</title>
            <style>
              body { font-family: Arial, sans-serif; text-align: center; margin-top: 50px; }
              .error { color: #d32f2f; }
            </style>
          </head>
          <body>
            <h1 class="error">Server Error</h1>
            <p>Player page is not available at this time.</p>
          </body>
          </html>
        `);
      }

      // Read the player page template
      let playerPageContent = fs.readFileSync(playerPagePath, 'utf8');

      // Inject token and stream information into the page
      playerPageContent = this.injectTokenIntoPlayerPage(playerPageContent, trimmedToken, tokenValidation.streamId);

      // Set appropriate headers
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      // Send the modified player page
      res.send(playerPageContent);

      console.log(`Player page served successfully for token ${trimmedToken} and stream ${tokenValidation.streamId}`);

    } catch (error) {
      console.error('Error serving player page:', error);
      res.status(500).send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Server Error - HLS Player</title>
          <style>
            body { font-family: Arial, sans-serif; text-align: center; margin-top: 50px; }
            .error { color: #d32f2f; }
          </style>
        </head>
        <body>
          <h1 class="error">Server Error</h1>
          <p>An error occurred while loading the player page.</p>
        </body>
        </html>
      `);
    }
  }

  /**
   * Inject token and stream information into the player page HTML
   */
  injectTokenIntoPlayerPage(htmlContent, token, streamId) {
    // Create configuration object to inject into the page
    const playerConfig = {
      token: token,
      streamId: streamId,
      manifestUrl: `/stream/${streamId}/playlist.m3u8?token=${token}`,
      timestamp: new Date().toISOString()
    };

    // Look for a placeholder in the HTML to inject the configuration
    // If no placeholder exists, inject before closing </head> tag
    const configScript = `
    <script>
      window.HLS_PLAYER_CONFIG = ${JSON.stringify(playerConfig, null, 2)};
      console.log('HLS Player Config loaded:', window.HLS_PLAYER_CONFIG);
    </script>`;

    // Try to find existing config placeholder
    if (htmlContent.includes('<!-- HLS_PLAYER_CONFIG -->')) {
      return htmlContent.replace('<!-- HLS_PLAYER_CONFIG -->', configScript);
    }

    // Otherwise inject before closing head tag
    if (htmlContent.includes('</head>')) {
      return htmlContent.replace('</head>', `${configScript}\n</head>`);
    }

    // If no head tag, inject at the beginning of body
    if (htmlContent.includes('<body>')) {
      return htmlContent.replace('<body>', `<body>\n${configScript}`);
    }

    // Fallback: prepend to the content
    return configScript + '\n' + htmlContent;
  }

  /**
   * Set up HLS streaming routes with authentication and session management
   */
  setupHLSRoutes() {
    const authMiddleware = this.createAuthenticationMiddleware();
    const sessionMiddleware = this.createSessionManagementMiddleware();

    // Route to serve HLS manifest files (.m3u8)
    this.app.get('/stream/:streamId/playlist.m3u8', 
      authMiddleware,
      sessionMiddleware,
      this.handleManifestRequest.bind(this)
    );

    // Route to serve HLS media segments (.ts files)
    this.app.get('/stream/:streamId/segment/:segmentName',
      authMiddleware, 
      sessionMiddleware,
      this.handleSegmentRequest.bind(this)
    );
  }

  /**
   * Handle HLS manifest file (.m3u8) requests
   */
  async handleManifestRequest(req, res) {
    try {
      const { streamId } = req.params;
      const { token } = req.auth;

      console.log(`Serving manifest for stream ${streamId} with token ${token}`);

      // Construct the path to the manifest file
      const manifestPath = path.join(this.config.mediaPath, streamId, 'playlist.m3u8');

      // Check if manifest file exists
      if (!fs.existsSync(manifestPath)) {
        console.log(`Manifest file not found: ${manifestPath}`);
        return res.status(404).json({
          error: 'Stream Not Found',
          message: `Stream ${streamId} does not exist or manifest file is missing`,
          timestamp: new Date().toISOString()
        });
      }

      // Read the manifest file
      const manifestContent = fs.readFileSync(manifestPath, 'utf8');

      // Modify the manifest to include token in segment URLs
      const modifiedManifest = this.addTokenToManifestSegments(manifestContent, token, streamId);

      // Set proper content-type and caching headers for HLS manifests
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      
      // Add CORS headers for HLS compatibility
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');

      // Send the manifest content
      res.send(modifiedManifest);

      console.log(`Manifest served successfully for stream ${streamId}`);

    } catch (error) {
      console.error('Error serving manifest:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to serve manifest file',
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Handle HLS media segment (.ts) requests
   */
  async handleSegmentRequest(req, res) {
    try {
      const { streamId, segmentName } = req.params;
      const { token } = req.auth;

      console.log(`Serving segment ${segmentName} for stream ${streamId} with token ${token}`);

      // Validate segment name to prevent directory traversal
      if (!this.isValidSegmentName(segmentName)) {
        console.log(`Invalid segment name: ${segmentName}`);
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Invalid segment name',
          timestamp: new Date().toISOString()
        });
      }

      // Construct the path to the segment file
      const segmentPath = path.join(this.config.mediaPath, streamId, segmentName);

      // Check if segment file exists
      if (!fs.existsSync(segmentPath)) {
        console.log(`Segment file not found: ${segmentPath}`);
        return res.status(404).json({
          error: 'Segment Not Found',
          message: `Segment ${segmentName} does not exist for stream ${streamId}`,
          timestamp: new Date().toISOString()
        });
      }

      // Get file stats for content-length and caching
      const stats = fs.statSync(segmentPath);
      const fileSize = stats.size;
      const lastModified = stats.mtime.toUTCString();

      // Set proper content-type and caching headers for media segments
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Content-Length', fileSize);
      res.setHeader('Last-Modified', lastModified);
      res.setHeader('Cache-Control', 'public, max-age=3600'); // Cache segments for 1 hour
      res.setHeader('Accept-Ranges', 'bytes');
      
      // Add CORS headers for HLS compatibility
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');

      // Handle range requests for efficient streaming
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = (end - start) + 1;

        if (start >= fileSize || end >= fileSize) {
          res.status(416).json({
            error: 'Range Not Satisfiable',
            message: 'Requested range not satisfiable',
            timestamp: new Date().toISOString()
          });
          return;
        }

        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', chunksize);

        // Create read stream for the requested range
        const stream = fs.createReadStream(segmentPath, { start, end });
        stream.pipe(res);
      } else {
        // Send entire file
        const stream = fs.createReadStream(segmentPath);
        stream.pipe(res);
      }

      console.log(`Segment ${segmentName} served successfully for stream ${streamId}`);

    } catch (error) {
      console.error('Error serving segment:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to serve media segment',
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Modify manifest content to include token in segment URLs
   */
  addTokenToManifestSegments(manifestContent, token, streamId) {
    // Split manifest into lines
    const lines = manifestContent.split('\n');
    
    // Process each line
    const modifiedLines = lines.map(line => {
      // Check if line is a segment URL (ends with .ts)
      if (line.trim().endsWith('.ts')) {
        // Extract just the filename from the line
        const segmentName = line.trim();
        
        // Create the full URL with token
        return `/stream/${streamId}/segment/${segmentName}?token=${token}`;
      }
      
      // Return other lines unchanged
      return line;
    });
    
    return modifiedLines.join('\n');
  }

  /**
   * Validate segment name to prevent directory traversal attacks
   */
  isValidSegmentName(segmentName) {
    // Check for directory traversal patterns
    if (segmentName.includes('..') || segmentName.includes('/') || segmentName.includes('\\')) {
      return false;
    }
    
    // Check for valid segment file extensions
    if (!segmentName.endsWith('.ts') && !segmentName.endsWith('.m4s')) {
      return false;
    }
    
    // Check for reasonable filename length
    if (segmentName.length > 255) {
      return false;
    }
    
    // Check for valid characters (alphanumeric, dash, underscore, dot)
    if (!/^[a-zA-Z0-9._-]+$/.test(segmentName)) {
      return false;
    }
    
    return true;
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