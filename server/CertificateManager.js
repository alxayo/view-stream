const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * Certificate Manager for handling SSL certificates
 * Supports both development (self-signed) and production certificates
 */
class CertificateManager {
  constructor(config = {}) {
    this.config = {
      keyPath: config.keyPath || './config/server.key',
      certPath: config.certPath || './config/server.crt',
      configDir: config.configDir || './config',
      ...config
    };
  }

  /**
   * Load SSL certificates from the configured paths
   * @returns {Object} SSL options object with key and cert
   * @throws {Error} If certificates cannot be loaded
   */
  loadCertificates() {
    try {
      // Check if certificate files exist
      if (!fs.existsSync(this.config.keyPath)) {
        throw new Error(`SSL private key not found at: ${this.config.keyPath}`);
      }

      if (!fs.existsSync(this.config.certPath)) {
        throw new Error(`SSL certificate not found at: ${this.config.certPath}`);
      }

      // Read certificate files
      const key = fs.readFileSync(this.config.keyPath, 'utf8');
      const cert = fs.readFileSync(this.config.certPath, 'utf8');

      // Validate certificate content
      this.validateCertificateContent(key, cert);

      return { key, cert };
    } catch (error) {
      throw new Error(`Failed to load SSL certificates: ${error.message}`);
    }
  }

  /**
   * Validate that the certificate content is properly formatted
   * @param {string} key - Private key content
   * @param {string} cert - Certificate content
   * @throws {Error} If certificate content is invalid
   */
  validateCertificateContent(key, cert) {
    // Check private key format
    if (!key.includes('-----BEGIN PRIVATE KEY-----') && 
        !key.includes('-----BEGIN RSA PRIVATE KEY-----')) {
      throw new Error('Invalid private key format');
    }

    // Check certificate format
    if (!cert.includes('-----BEGIN CERTIFICATE-----')) {
      throw new Error('Invalid certificate format');
    }

    // Basic length checks
    if (key.length < 100) {
      throw new Error('Private key appears to be too short');
    }

    if (cert.length < 100) {
      throw new Error('Certificate appears to be too short');
    }
  }

  /**
   * Check if certificates exist and are valid
   * @returns {Object} Status information about certificates
   */
  checkCertificateStatus() {
    const status = {
      keyExists: fs.existsSync(this.config.keyPath),
      certExists: fs.existsSync(this.config.certPath),
      isValid: false,
      expiryDate: null,
      daysUntilExpiry: null,
      issuer: null,
      subject: null,
      error: null
    };

    try {
      if (status.keyExists && status.certExists) {
        // Try to load certificates to validate format
        const { key, cert } = this.loadCertificates();
        status.isValid = true;

        // Get certificate details using OpenSSL if available
        try {
          const certInfo = this.getCertificateInfo();
          status.expiryDate = certInfo.expiryDate;
          status.daysUntilExpiry = certInfo.daysUntilExpiry;
          status.issuer = certInfo.issuer;
          status.subject = certInfo.subject;
        } catch (opensslError) {
          // OpenSSL not available or certificate parsing failed
          // This is not critical, so we continue
          status.error = `Certificate details unavailable: ${opensslError.message}`;
        }
      }
    } catch (error) {
      status.error = error.message;
    }

    return status;
  }

  /**
   * Get detailed certificate information using OpenSSL
   * @returns {Object} Certificate information
   */
  getCertificateInfo() {
    try {
      // Get certificate expiry date
      const expiryOutput = execSync(
        `openssl x509 -in "${this.config.certPath}" -noout -enddate`,
        { encoding: 'utf8' }
      );
      
      const expiryMatch = expiryOutput.match(/notAfter=(.+)/);
      const expiryDate = expiryMatch ? new Date(expiryMatch[1]) : null;
      
      // Calculate days until expiry
      const daysUntilExpiry = expiryDate ? 
        Math.ceil((expiryDate - new Date()) / (1000 * 60 * 60 * 24)) : null;

      // Get certificate subject
      const subjectOutput = execSync(
        `openssl x509 -in "${this.config.certPath}" -noout -subject`,
        { encoding: 'utf8' }
      );
      
      const subject = subjectOutput.replace('subject=', '').trim();

      // Get certificate issuer
      const issuerOutput = execSync(
        `openssl x509 -in "${this.config.certPath}" -noout -issuer`,
        { encoding: 'utf8' }
      );
      
      const issuer = issuerOutput.replace('issuer=', '').trim();

      return {
        expiryDate,
        daysUntilExpiry,
        subject,
        issuer
      };
    } catch (error) {
      throw new Error(`Failed to get certificate information: ${error.message}`);
    }
  }

  /**
   * Generate development SSL certificates using the existing script
   * @returns {boolean} True if certificates were generated successfully
   */
  generateDevelopmentCertificates() {
    try {
      const scriptPath = './scripts/generate-ssl-certs.sh';
      
      // Check if the generation script exists
      if (!fs.existsSync(scriptPath)) {
        throw new Error(`Certificate generation script not found: ${scriptPath}`);
      }

      // Execute the certificate generation script
      execSync(`bash "${scriptPath}"`, { 
        stdio: 'inherit',
        cwd: process.cwd()
      });

      // Verify certificates were created
      const status = this.checkCertificateStatus();
      if (!status.isValid) {
        throw new Error('Certificate generation completed but certificates are not valid');
      }

      return true;
    } catch (error) {
      throw new Error(`Failed to generate development certificates: ${error.message}`);
    }
  }

  /**
   * Get production certificate setup instructions
   * @returns {string} Instructions for setting up production certificates
   */
  getProductionInstructions() {
    return `
PRODUCTION SSL CERTIFICATE SETUP INSTRUCTIONS
=============================================

For production deployment, you should use certificates from a trusted Certificate Authority (CA).
Here are the recommended approaches:

1. USING LET'S ENCRYPT (FREE, AUTOMATED)
   - Install Certbot: https://certbot.eff.org/
   - Generate certificates:
     certbot certonly --standalone -d yourdomain.com
   - Certificates will be saved to: /etc/letsencrypt/live/yourdomain.com/
   - Copy files to your application:
     cp /etc/letsencrypt/live/yourdomain.com/privkey.pem ${this.config.keyPath}
     cp /etc/letsencrypt/live/yourdomain.com/fullchain.pem ${this.config.certPath}
   - Set up auto-renewal:
     crontab -e
     Add: 0 12 * * * /usr/bin/certbot renew --quiet

2. USING A COMMERCIAL CA (PAID)
   - Purchase SSL certificate from a trusted CA (DigiCert, GlobalSign, etc.)
   - Generate Certificate Signing Request (CSR):
     openssl req -new -newkey rsa:4096 -nodes -keyout ${this.config.keyPath} -out server.csr
   - Submit CSR to your CA and follow their verification process
   - Download the issued certificate and save as ${this.config.certPath}

3. USING CLOUD PROVIDER CERTIFICATES
   - AWS Certificate Manager (ACM): Use with Application Load Balancer
   - Cloudflare: Use Cloudflare's SSL/TLS encryption
   - Google Cloud: Use Google-managed SSL certificates

4. ENVIRONMENT VARIABLES
   Set these environment variables for production:
   - SSL_KEY_PATH: Path to your private key file
   - SSL_CERT_PATH: Path to your certificate file
   
   Example:
   export SSL_KEY_PATH="/etc/ssl/private/server.key"
   export SSL_CERT_PATH="/etc/ssl/certs/server.crt"

5. FILE PERMISSIONS
   Ensure proper file permissions for security:
   chmod 600 ${this.config.keyPath}    # Private key should be readable only by owner
   chmod 644 ${this.config.certPath}   # Certificate can be readable by all

6. CERTIFICATE MONITORING
   - Monitor certificate expiry dates
   - Set up alerts for certificates expiring within 30 days
   - Test certificate renewal process regularly

SECURITY NOTES:
- Never commit private keys to version control
- Use strong private keys (4096-bit RSA minimum)
- Keep private keys secure and backed up
- Regularly update certificates before expiry
- Use HSTS headers to enforce HTTPS (already implemented in server)

Current Configuration:
- Private Key Path: ${this.config.keyPath}
- Certificate Path: ${this.config.certPath}
- Config Directory: ${this.config.configDir}
`;
  }

  /**
   * Print certificate status and instructions
   */
  printStatus() {
    const status = this.checkCertificateStatus();
    
    console.log('\n=== SSL CERTIFICATE STATUS ===');
    console.log(`Private Key: ${status.keyExists ? '✓ Found' : '✗ Missing'} (${this.config.keyPath})`);
    console.log(`Certificate: ${status.certExists ? '✓ Found' : '✗ Missing'} (${this.config.certPath})`);
    console.log(`Valid: ${status.isValid ? '✓ Yes' : '✗ No'}`);
    
    if (status.error) {
      console.log(`Error: ${status.error}`);
    }
    
    if (status.expiryDate) {
      console.log(`Expires: ${status.expiryDate.toISOString()}`);
      console.log(`Days until expiry: ${status.daysUntilExpiry}`);
      
      if (status.daysUntilExpiry < 30) {
        console.log('⚠️  WARNING: Certificate expires within 30 days!');
      }
    }
    
    if (status.subject) {
      console.log(`Subject: ${status.subject}`);
    }
    
    if (status.issuer) {
      console.log(`Issuer: ${status.issuer}`);
      
      // Check if it's a self-signed certificate
      if (status.subject === status.issuer) {
        console.log('📝 This is a self-signed certificate (development only)');
      }
    }
    
    console.log('===============================\n');
    
    // Provide guidance based on status
    if (!status.keyExists || !status.certExists) {
      console.log('🔧 To generate development certificates, run:');
      console.log('   npm run generate-certs');
      console.log('   or: bash scripts/generate-ssl-certs.sh\n');
    }
    
    if (status.isValid && status.subject === status.issuer) {
      console.log('🚀 For production deployment, use certificates from a trusted CA.');
      console.log('   Run: node -e "require(\'./server/CertificateManager\').printProductionInstructions()" for details\n');
    }
  }

  /**
   * Print production setup instructions
   */
  static printProductionInstructions() {
    const manager = new CertificateManager();
    console.log(manager.getProductionInstructions());
  }
}

module.exports = CertificateManager;