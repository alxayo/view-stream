# HLS Streaming Server

A secure HLS streaming server with token-based authentication and concurrent session management.

## Project Structure

```
├── server/          # Node.js server application files
├── client/          # Web client HTML, CSS, and JavaScript files  
├── media/           # HLS manifest (.m3u8) and segment (.ts) files
├── config/          # Token configuration and server settings
├── package.json     # Node.js project configuration
└── README.md        # Project documentation
```

## Prerequisites

- Node.js 16.0.0 or higher
- npm (comes with Node.js)

## Installation

Dependencies have been installed and are ready to use:

```bash
npm install  # Already completed
```

**Installed Dependencies:**
- Express v4.21.2 (HTTP server framework)
- Built-in Node.js modules: https, fs, path

## Usage

```bash
npm start
```

## Development

```bash
npm run dev
```

## SSL Certificate Setup

The server requires SSL certificates to run HTTPS. Different approaches are available for development and production:

### Development Certificates (Self-Signed)

For development, you can generate self-signed certificates:

```bash
# Generate development certificates
npm run generate-certs

# Check certificate status
npm run cert-status
```

The certificates will be created in the `config/` directory:
- `config/server.key` - Private key
- `config/server.crt` - Certificate

**Note:** Self-signed certificates will show security warnings in browsers. This is normal for development.

### Production Certificates

For production deployment, use certificates from a trusted Certificate Authority:

```bash
# Get detailed production setup instructions
npm run production-cert-help
```

#### Quick Production Setup

1. **Using Let's Encrypt (Free):**
   ```bash
   # Install certbot and generate certificates
   certbot certonly --standalone -d yourdomain.com
   
   # Copy certificates to config directory
   cp /etc/letsencrypt/live/yourdomain.com/privkey.pem config/server.key
   cp /etc/letsencrypt/live/yourdomain.com/fullchain.pem config/server.crt
   ```

2. **Using Environment Variables:**
   ```bash
   export SSL_KEY_PATH="/path/to/your/private.key"
   export SSL_CERT_PATH="/path/to/your/certificate.crt"
   npm start
   ```

### Certificate Management

The server includes built-in certificate management features:

- **Automatic validation** of certificate format and content
- **Expiry monitoring** with warnings for certificates expiring within 30 days
- **Status reporting** during server startup (development mode)
- **Production guidance** with detailed setup instructions

#### Certificate Management Commands

```bash
# Check certificate status
npm run cert-status

# View detailed certificate information
npm run cert-info

# Generate new development certificates
npm run generate-certs

# Get production setup instructions
npm run production-cert-help
```

### Troubleshooting SSL Issues

If you encounter SSL-related errors:

1. **Check certificate status:**
   ```bash
   npm run cert-status
   ```

2. **Regenerate development certificates:**
   ```bash
   rm config/server.key config/server.crt
   npm run generate-certs
   ```

3. **Verify certificate files exist:**
   ```bash
   ls -la config/server.*
   ```

4. **Test certificate validity:**
   ```bash
   openssl x509 -in config/server.crt -text -noout
   ```