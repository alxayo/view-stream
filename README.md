# HLS Streaming Server - Quick Start Guide

A secure HLS streaming server with token-based authentication and concurrent session management.

## Table of Contents
1. [Prerequisites & Installation](#prerequisites--installation)
2. [Starting the Application](#starting-the-application)
3. [Configuration Options](#configuration-options)
4. [Using the Application](#using-the-application)
5. [Logs & Monitoring](#logs--monitoring)
6. [Troubleshooting](#troubleshooting)

## Prerequisites & Installation

### System Requirements
- **Node.js**: 16.0.0 or higher
- **npm**: Comes with Node.js
- **OpenSSL**: For SSL certificate generation (usually pre-installed on macOS/Linux)

### Quick Installation
```bash
# Clone or download the project
# Navigate to project directory
cd hls-streaming-server

# Install dependencies (if not already done)
npm install
```

**Installed Dependencies:**
- Express v4.18.2 (HTTP server framework)
- Jest v29.7.0 (Testing framework)
- Supertest v7.1.4 (HTTP testing)

## Starting the Application

### Step 1: Generate SSL Certificates (First Time Only)

The server requires SSL certificates for HTTPS. For development, generate self-signed certificates:

```bash
# Generate development certificates
npm run generate-certs

# Verify certificate status
npm run cert-status
```

This creates:
- `config/server.key` - Private key
- `config/server.crt` - SSL certificate

### Step 2: Start the Server

```bash
# Start the server
npm start

# Alternative: Development mode (same as start)
npm run dev
```

**Expected Output:**
```
Checking SSL certificate status...
✅ SSL certificates are valid and ready for use
[timestamp] [INFO] System: server_initialized
HTTPS Server running on port 8443
HTTP Server running on port 8080 (redirects to HTTPS)
```

### Step 3: Access the Application

Open your browser and navigate to:
- **Main Interface**: https://localhost:8443/client
- **Health Check**: https://localhost:8443/health

**Note**: You'll see a security warning for self-signed certificates. Click "Advanced" → "Proceed to localhost" to continue.

## Configuration Options

### Environment Variables

Configure the server using environment variables:

```bash
# Server Ports
export HTTPS_PORT=8443          # HTTPS port (default: 8443)
export HTTP_PORT=8080           # HTTP port for redirects (default: 8080)

# SSL Certificates
export SSL_KEY_PATH="./config/server.key"    # Private key path
export SSL_CERT_PATH="./config/server.crt"   # Certificate path

# File Paths
export MEDIA_PATH="./media"      # HLS media files location
export CLIENT_PATH="./client"    # Client files location

# Logging Configuration
export LOG_LEVEL="info"          # Log level: error, warn, info, debug, trace
export ENABLE_FILE_LOGGING="true"           # Enable file logging
export LOG_FILE_PATH="./logs/hls-server.log" # Log file location

# Example: Start with custom configuration
export HTTPS_PORT=9443 LOG_LEVEL=debug npm start
```

### Token Configuration

Edit `config/tokens.json` to manage access tokens:

```json
{
  "tokens": {
    "your-token-id": {
      "streamId": "stream1",
      "description": "User description",
      "createdAt": "2024-01-01T00:00:00Z",
      "expiresAt": "2024-12-31T23:59:59Z"  // Optional expiry
    }
  }
}
```

**Pre-configured Demo Tokens:**
- `demo-token-001`, `demo-token-002`, `demo-token-003` → `stream1`
- `premium-user-001`, `premium-user-002` → `stream2`
- `live-event-001` → `stream3`
- `admin-preview` → `stream4`

### Available Streams

The server includes sample HLS streams in the `media/` directory:

| Stream ID | Duration | Segments | Description |
|-----------|----------|----------|-------------|
| stream1   | 30s      | 3 × 10s  | Basic demo stream |
| stream2   | 48s      | 4 × 12s  | Premium content |
| stream3   | 40s      | 5 × 8s   | Live event stream |
| stream4   | 30s      | 2 × 15s  | Admin preview |

## Using the Application

### Step 1: Access the Client Interface

1. Open https://localhost:8443/client
2. You'll see a token input form

### Step 2: Enter a Valid Token

Use one of the demo tokens:
- Enter: `demo-token-001`
- Click "Access Stream"

### Step 3: Watch the Stream

After successful token validation:
- You'll be redirected to the video player
- The HLS stream will start playing automatically
- Player includes standard video controls

### Client Features

**Token Validation:**
- Real-time token verification
- Clear error messages for invalid tokens
- Automatic redirection to player on success

**Video Player:**
- HTML5 video player with HLS support
- Automatic stream loading
- Standard playback controls (play, pause, seek, volume)
- Session notifications for concurrent usage detection

**Session Management:**
- Concurrent usage detection
- Automatic session termination for duplicate logins
- Real-time notifications via Server-Sent Events

### API Endpoints

**Public Endpoints:**
- `GET /health` - Server health check
- `GET /client` - Token input interface
- `GET /player?token=<token>` - Video player (requires valid token)
- `POST /validate-token` - Token validation API

**Protected Endpoints (require valid token):**
- `GET /stream/:streamId/playlist.m3u8?token=<token>` - HLS manifest
- `GET /stream/:streamId/segment/:segmentName?token=<token>` - Video segments

**Example API Usage:**
```bash
# Health check
curl https://localhost:8443/health

# Validate token
curl -X POST https://localhost:8443/validate-token \
  -H "Content-Type: application/json" \
  -d '{"token":"demo-token-001"}'

# Access HLS manifest (requires valid token)
curl "https://localhost:8443/stream/stream1/playlist.m3u8?token=demo-token-001"
```

## Logs & Monitoring

### Log Levels

The server supports multiple log levels:
- **error**: Critical errors only
- **warn**: Warnings and errors
- **info**: General information (default)
- **debug**: Detailed debugging information
- **trace**: Very detailed tracing

### Log Categories

Logs are categorized for easy filtering:

**Authentication Events:**
```json
{
  "timestamp": "2024-01-01T12:00:00.000Z",
  "level": "INFO",
  "message": "Authentication: authentication_successful",
  "category": "authentication",
  "token": "demo-tok...",
  "streamId": "stream1",
  "ip": "127.0.0.1"
}
```

**Session Management:**
```json
{
  "timestamp": "2024-01-01T12:00:00.000Z",
  "level": "INFO", 
  "message": "Session: concurrent_usage_detected",
  "category": "session",
  "token": "demo-tok...",
  "existingClientId": "abc123",
  "newClientId": "def456"
}
```

**HTTP Requests:**
```json
{
  "timestamp": "2024-01-01T12:00:00.000Z",
  "level": "INFO",
  "message": "GET /stream/stream1/playlist.m3u8 200",
  "category": "http",
  "method": "GET",
  "statusCode": 200,
  "responseTime": "15ms",
  "ip": "127.0.0.1"
}
```

**Streaming Activity:**
```json
{
  "timestamp": "2024-01-01T12:00:00.000Z",
  "level": "INFO",
  "message": "Streaming: manifest_requested",
  "category": "streaming",
  "streamId": "stream1",
  "token": "demo-tok..."
}
```

### Log Locations

**Console Output:**
- All logs are displayed in the terminal by default
- Colored output for different log levels
- Real-time monitoring during development

**File Logging:**
Enable file logging with environment variables:
```bash
export ENABLE_FILE_LOGGING="true"
export LOG_FILE_PATH="./logs/hls-server.log"
npm start
```

**Log File Features:**
- JSON format for easy parsing
- Automatic log rotation (10MB max file size)
- Keeps 5 historical log files
- Structured metadata for filtering

### Monitoring Commands

```bash
# View real-time logs (if file logging enabled)
tail -f logs/hls-server.log

# Filter authentication events
grep '"category":"authentication"' logs/hls-server.log

# Filter error logs
grep '"level":"ERROR"' logs/hls-server.log

# Monitor HTTP requests
grep '"category":"http"' logs/hls-server.log

# Check session management
grep '"category":"session"' logs/hls-server.log
```

### Key Metrics to Monitor

**Authentication:**
- `authentication_successful` - Successful token validations
- `authentication_failed` - Failed authentication attempts
- `authorization_failed` - Token valid but wrong stream access

**Session Management:**
- `concurrent_usage_detected` - Multiple clients using same token
- `session_activity` - Active streaming sessions
- `client_disconnected` - Client disconnections

**Performance:**
- HTTP response times in request logs
- Error rates (4xx/5xx status codes)
- Stream access patterns

**Security:**
- Failed authentication attempts
- Invalid token usage patterns
- Unusual access patterns

## Troubleshooting

### Common Issues

**1. SSL Certificate Errors**
```
Error: ENOENT: no such file or directory, open './config/server.key'
```
**Solution:**
```bash
npm run generate-certs
npm run cert-status
```

**2. Port Already in Use**
```
Error: listen EADDRINUSE :::8443
```
**Solution:**
```bash
# Find process using the port
lsof -i :8443

# Kill the process or use different port
export HTTPS_PORT=9443
npm start
```

**3. Token Validation Fails**
```
{"error":"Token not found","message":"The provided token does not exist"}
```
**Solution:**
- Check `config/tokens.json` for valid tokens
- Verify token spelling and case sensitivity
- Use demo tokens: `demo-token-001`, `demo-token-002`, etc.

**4. Stream Not Found**
```
{"error":"Stream not found","message":"The requested stream does not exist"}
```
**Solution:**
- Verify stream directory exists in `media/`
- Check that playlist.m3u8 file exists
- Ensure token is associated with correct streamId

**5. Browser Security Warnings**
**Solution:**
- For development: Click "Advanced" → "Proceed to localhost"
- For production: Use proper SSL certificates from a CA

### Debug Mode

Enable detailed debugging:
```bash
export LOG_LEVEL="debug"
npm start
```

This provides:
- Detailed request/response logging
- Token validation steps
- Session management details
- File system operations
- Certificate validation process

### Testing Commands

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Test specific components
npm test -- --testNamePattern="TokenService"
npm test -- --testNamePattern="SessionManager"
```

### Health Checks

**Server Health:**
```bash
curl https://localhost:8443/health
```

**Expected Response:**
```json
{
  "status": "healthy",
  "timestamp": "2024-01-01T12:00:00.000Z",
  "services": {
    "tokenService": true,
    "sessionManager": true
  }
}
```

**Certificate Status:**
```bash
npm run cert-status
npm run cert-info
```

### Getting Help

**Certificate Issues:**
```bash
npm run production-cert-help
```

**Log Analysis:**
- Check console output for immediate issues
- Enable file logging for persistent monitoring
- Use log categories to filter specific issues
- Monitor authentication and session events for security

**Performance Issues:**
- Check HTTP response times in logs
- Monitor concurrent session counts
- Verify media file accessibility
- Check disk space for log files

This completes the comprehensive quick-start guide. The server is now ready for development and testing with proper monitoring and troubleshooting capabilities.