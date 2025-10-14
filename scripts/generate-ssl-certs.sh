#!/bin/bash

# Script to generate self-signed SSL certificates for development

CERT_DIR="./config"
KEY_FILE="$CERT_DIR/server.key"
CERT_FILE="$CERT_DIR/server.crt"

# Create config directory if it doesn't exist
mkdir -p "$CERT_DIR"

# Check if certificates already exist
if [ -f "$KEY_FILE" ] && [ -f "$CERT_FILE" ]; then
    echo "SSL certificates already exist:"
    echo "  Key: $KEY_FILE"
    echo "  Certificate: $CERT_FILE"
    echo ""
    echo "To regenerate certificates, delete the existing files and run this script again."
    exit 0
fi

echo "Generating self-signed SSL certificates for development..."
echo ""

# Generate private key and certificate
openssl req -x509 -newkey rsa:4096 -keyout "$KEY_FILE" -out "$CERT_FILE" -days 365 -nodes \
    -subj "/C=US/ST=Development/L=Development/O=HLS Streaming Server/OU=Development/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,DNS:127.0.0.1,IP:127.0.0.1"

if [ $? -eq 0 ]; then
    echo ""
    echo "SSL certificates generated successfully:"
    echo "  Key: $KEY_FILE"
    echo "  Certificate: $CERT_FILE"
    echo ""
    echo "These are self-signed certificates for development only."
    echo "For production, use certificates from a trusted Certificate Authority."
    echo ""
    echo "You may need to accept the security warning in your browser when accessing https://localhost:8443"
else
    echo ""
    echo "Failed to generate SSL certificates."
    echo "Make sure OpenSSL is installed and try again."
    exit 1
fi