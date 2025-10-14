# Design Document

## Overview

The HLS streaming server will be built using Node.js with Express.js for HTTP handling and native HTTPS support. The system consists of three main components: a token validation service, an HLS streaming server, and a simple web client. The server will use file-based token storage with real-time session tracking to prevent concurrent usage.

## Architecture

```mermaid
graph TB
    Client[Web Client] --> LB[Load Balancer/HTTPS]
    LB --> Server[Node.js HLS Server]
    Server --> TokenStore[Token File Store]
    Server --> MediaStore[HLS Media Files]
    Server --> SessionMgr[Session Manager]
    
    subgraph "Client Components"
        LoginPage[Token Input Page]
        PlayerPage[HLS Player Page]
    end
    
    subgraph "Server Components"
        AuthMiddleware[Token Auth Middleware]
        HLSHandler[HLS Stream Handler]
        SessionTracker[Concurrent Session Tracker]
        FileWatcher[Token File Watcher]
    end
```

## Components and Interfaces

### 1. Token Authentication Service

**Purpose:** Validates tokens and manages access permissions

**Key Methods:**
- `validateToken(token, streamId)` - Validates token for specific stream
- `loadTokens()` - Loads tokens from file system
- `reloadTokens()` - Hot-reloads token file changes

**Token File Format (JSON):**
```json
{
  "tokens": {
    "token123": {
      "streamId": "stream1",
      "description": "User A access to Stream 1"
    },
    "token456": {
      "streamId": "stream1", 
      "description": "User B access to Stream 1"
    },
    "token789": {
      "streamId": "stream2",
      "description": "User C access to Stream 2"
    }
  }
}
```

### 2. Session Management Service

**Purpose:** Tracks active sessions and prevents concurrent token usage

**Key Methods:**
- `registerSession(token, clientId, response)` - Registers new client session
- `terminateSession(token, reason)` - Terminates existing session
- `isTokenInUse(token)` - Checks if token has active session

**Session Data Structure:**
```javascript
{
  token: string,
  clientId: string,
  streamId: string,
  connectedAt: Date,
  lastActivity: Date,
  response: ServerResponse // For sending notifications
}
```

### 3. HLS Stream Handler

**Purpose:** Serves HLS manifest files and media segments with authentication

**Key Routes:**
- `GET /stream/:streamId/playlist.m3u8?token=:token` - Serves HLS manifest
- `GET /stream/:streamId/segment/:segmentId?token=:token` - Serves media segments
- `GET /` - Serves token input page
- `POST /validate-token` - Validates token and redirects to player
- `GET /player` - Serves HLS player page

### 4. Web Client Components

#### Token Input Page
- Simple HTML form for token entry
- AJAX validation with server
- Error display for invalid tokens
- Redirect to player on success

#### HLS Player Page  
- HTML5 video element with HLS.js library (minimal dependency)
- Basic controls: play, pause, stop
- WebSocket connection for session notifications
- Token-based stream URL generation

## Data Models

### Token Model
```javascript
{
  id: string,           // Token identifier
  streamId: string,     // Associated stream ID
  description: string,  // Human readable description
  createdAt: Date,     // Token creation time
  expiresAt: Date      // Optional expiration
}
```

### Session Model
```javascript
{
  token: string,        // Token being used
  clientId: string,     // Unique client identifier
  streamId: string,     // Stream being accessed
  connectedAt: Date,    // Connection timestamp
  lastActivity: Date,   // Last request timestamp
  ipAddress: string,    // Client IP for logging
  userAgent: string     // Client user agent
}
```

### Stream Model
```javascript
{
  id: string,           // Stream identifier
  name: string,         // Display name
  manifestPath: string, // Path to .m3u8 file
  segmentPath: string,  // Base path for segments
  duration: number      // Stream duration in seconds
}
```

## Error Handling

### Authentication Errors
- **Invalid Token (401):** Token not found in token store
- **Unauthorized Stream (403):** Token valid but not for requested stream
- **Session Conflict (409):** Token already in use by another client

### Streaming Errors
- **Stream Not Found (404):** Requested stream ID doesn't exist
- **Segment Not Found (404):** Requested media segment missing
- **Server Error (500):** Internal server errors with logging

### Client-Side Error Handling
- Network connectivity issues with retry logic
- Stream loading failures with user feedback
- Session termination notifications with reconnection options

## Testing Strategy

### Unit Tests
- Token validation logic
- Session management operations
- File watching and reloading
- URL parsing and validation

### Integration Tests
- End-to-end token authentication flow
- HLS streaming with valid tokens
- Concurrent session detection and termination
- Client-server communication

### Load Testing
- Multiple concurrent streams
- Token validation performance
- Session cleanup under load
- Memory usage monitoring

## Security Considerations

### HTTPS Enforcement
- Redirect all HTTP requests to HTTPS
- Use strong TLS configuration
- Implement HSTS headers

### Token Security
- Tokens transmitted only over HTTPS
- No token logging in production
- Secure token generation recommendations

### Session Security
- Client identification using secure methods
- Session timeout for inactive connections
- Rate limiting for authentication attempts

## Performance Optimizations

### Caching Strategy
- In-memory token cache with file watching
- HLS manifest caching with appropriate headers
- Static asset caching for client files

### Connection Management
- Keep-alive connections for streaming
- Efficient session cleanup
- Memory-efficient session storage

### Monitoring
- Active session count tracking
- Token usage analytics
- Error rate monitoring
- Performance metrics collection