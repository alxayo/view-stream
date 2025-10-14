#!/usr/bin/env node

/**
 * Certificate Management CLI Utility
 * Provides command-line interface for SSL certificate operations
 */

const CertificateManager = require('../server/CertificateManager');
const path = require('path');

// Parse command line arguments
const args = process.argv.slice(2);
const command = args[0];

// Initialize certificate manager
const certManager = new CertificateManager({
  keyPath: process.env.SSL_KEY_PATH || './config/server.key',
  certPath: process.env.SSL_CERT_PATH || './config/server.crt',
  configDir: './config'
});

/**
 * Display help information
 */
function showHelp() {
  console.log(`
Certificate Manager CLI
======================

Usage: node scripts/cert-manager.js <command>

Commands:
  status      Show current certificate status
  generate    Generate development certificates
  info        Show detailed certificate information
  help        Show this help message
  production  Show production setup instructions

Examples:
  node scripts/cert-manager.js status
  node scripts/cert-manager.js generate
  node scripts/cert-manager.js production

Environment Variables:
  SSL_KEY_PATH    Path to SSL private key (default: ./config/server.key)
  SSL_CERT_PATH   Path to SSL certificate (default: ./config/server.crt)
`);
}

/**
 * Show certificate status
 */
function showStatus() {
  console.log('Checking SSL certificate status...\n');
  certManager.printStatus();
}

/**
 * Generate development certificates
 */
function generateCertificates() {
  console.log('Generating development SSL certificates...\n');
  
  try {
    const success = certManager.generateDevelopmentCertificates();
    
    if (success) {
      console.log('✅ Development certificates generated successfully!\n');
      showStatus();
    }
  } catch (error) {
    console.error('❌ Failed to generate certificates:', error.message);
    console.log('\nTroubleshooting:');
    console.log('1. Ensure OpenSSL is installed and available in PATH');
    console.log('2. Check that the scripts/generate-ssl-certs.sh file exists and is executable');
    console.log('3. Verify write permissions to the config/ directory');
    process.exit(1);
  }
}

/**
 * Show detailed certificate information
 */
function showInfo() {
  const status = certManager.checkCertificateStatus();
  
  console.log('=== DETAILED CERTIFICATE INFORMATION ===\n');
  
  console.log('File Status:');
  console.log(`  Private Key: ${status.keyExists ? '✓ Found' : '✗ Missing'} (${certManager.config.keyPath})`);
  console.log(`  Certificate: ${status.certExists ? '✓ Found' : '✗ Missing'} (${certManager.config.certPath})`);
  console.log(`  Valid Format: ${status.isValid ? '✓ Yes' : '✗ No'}`);
  
  if (status.error) {
    console.log(`  Error: ${status.error}`);
  }
  
  console.log('\nCertificate Details:');
  if (status.subject) {
    console.log(`  Subject: ${status.subject}`);
  }
  
  if (status.issuer) {
    console.log(`  Issuer: ${status.issuer}`);
    
    if (status.subject === status.issuer) {
      console.log('  Type: Self-signed (Development)');
    } else {
      console.log('  Type: CA-signed (Production)');
    }
  }
  
  if (status.expiryDate) {
    console.log(`  Expires: ${status.expiryDate.toISOString()}`);
    console.log(`  Days Until Expiry: ${status.daysUntilExpiry}`);
    
    if (status.daysUntilExpiry < 30) {
      console.log('  ⚠️  WARNING: Certificate expires within 30 days!');
    } else if (status.daysUntilExpiry < 7) {
      console.log('  🚨 CRITICAL: Certificate expires within 7 days!');
    }
  }
  
  console.log('\n==========================================');
}

/**
 * Show production instructions
 */
function showProductionInstructions() {
  CertificateManager.printProductionInstructions();
}

// Handle commands
switch (command) {
  case 'status':
    showStatus();
    break;
    
  case 'generate':
    generateCertificates();
    break;
    
  case 'info':
    showInfo();
    break;
    
  case 'production':
    showProductionInstructions();
    break;
    
  case 'help':
  case '--help':
  case '-h':
    showHelp();
    break;
    
  default:
    if (command) {
      console.error(`❌ Unknown command: ${command}\n`);
    }
    showHelp();
    process.exit(1);
}