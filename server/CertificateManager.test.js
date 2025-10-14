const CertificateManager = require('./CertificateManager');
const fs = require('fs');
const path = require('path');

describe('CertificateManager', () => {
  let certManager;
  const testConfigDir = './test-config';
  const testKeyPath = path.join(testConfigDir, 'test.key');
  const testCertPath = path.join(testConfigDir, 'test.crt');

  beforeEach(() => {
    certManager = new CertificateManager({
      keyPath: testKeyPath,
      certPath: testCertPath,
      configDir: testConfigDir
    });
  });

  afterEach(() => {
    // Clean up test files
    if (fs.existsSync(testConfigDir)) {
      if (fs.existsSync(testKeyPath)) fs.unlinkSync(testKeyPath);
      if (fs.existsSync(testCertPath)) fs.unlinkSync(testCertPath);
      fs.rmdirSync(testConfigDir);
    }
  });

  describe('checkCertificateStatus', () => {
    test('should return false for missing certificates', () => {
      const status = certManager.checkCertificateStatus();
      
      expect(status.keyExists).toBe(false);
      expect(status.certExists).toBe(false);
      expect(status.isValid).toBe(false);
    });

    test('should detect existing certificates', () => {
      // Create test directory
      if (!fs.existsSync(testConfigDir)) {
        fs.mkdirSync(testConfigDir);
      }

      // Create mock certificate files
      const mockKey = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC8JUvqBDtJHE6K
mnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRvmlNFwR6bNYNVkVfiFuZQ
idBN+Y4TmwH+nvPRfE5o4Q==
-----END PRIVATE KEY-----`;

      const mockCert = `-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIJAPxNoo0qtKYkMA0GCSqGSIb3DQEBCwUAMFwxCzAJBgNV
BAYTAlVTMRQwEgYDVQQIDAtEZXZlbG9wbWVudDEUMBIGA1UEBwwLRGV2ZWxvcG1l
bnQxITAfBgNVBAoMGEhMUyBTdHJlYW1pbmcgU2VydmVyMA0GCSqGSIb3DQEBCwUA
A4ICAQCcJe9qBDtJHE6KmnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRv
-----END CERTIFICATE-----`;

      fs.writeFileSync(testKeyPath, mockKey);
      fs.writeFileSync(testCertPath, mockCert);

      const status = certManager.checkCertificateStatus();
      
      expect(status.keyExists).toBe(true);
      expect(status.certExists).toBe(true);
      expect(status.isValid).toBe(true);
    });
  });

  describe('validateCertificateContent', () => {
    test('should validate proper certificate format', () => {
      const validKey = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC8JUvqBDtJHE6K
mnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRvmlNFwR6bNYNVkVfiFuZQ
idBN+Y4TmwH+nvPRfE5o4Q==
-----END PRIVATE KEY-----`;

      const validCert = `-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIJAPxNoo0qtKYkMA0GCSqGSIb3DQEBCwUAMFwxCzAJBgNV
BAYTAlVTMRQwEgYDVQQIDAtEZXZlbG9wbWVudDEUMBIGA1UEBwwLRGV2ZWxvcG1l
bnQxITAfBgNVBAoMGEhMUyBTdHJlYW1pbmcgU2VydmVyMA0GCSqGSIb3DQEBCwUA
A4ICAQCcJe9qBDtJHE6KmnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRv
-----END CERTIFICATE-----`;

      expect(() => {
        certManager.validateCertificateContent(validKey, validCert);
      }).not.toThrow();
    });

    test('should reject invalid key format', () => {
      const invalidKey = 'not a valid key';
      const validCert = `-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIJAPxNoo0qtKYkMA0GCSqGSIb3DQEBCwUAMFwxCzAJBgNV
BAYTAlVTMRQwEgYDVQQIDAtEZXZlbG9wbWVudDEUMBIGA1UEBwwLRGV2ZWxvcG1l
bnQxITAfBgNVBAoMGEhMUyBTdHJlYW1pbmcgU2VydmVyMA0GCSqGSIb3DQEBCwUA
A4ICAQCcJe9qBDtJHE6KmnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRv
-----END CERTIFICATE-----`;

      expect(() => {
        certManager.validateCertificateContent(invalidKey, validCert);
      }).toThrow('Invalid private key format');
    });

    test('should reject invalid certificate format', () => {
      const validKey = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC8JUvqBDtJHE6K
mnDnyRiqXAsR22zRXb4p9UEEwUspduF0FXtc2loKUnRvmlNFwR6bNYNVkVfiFuZQ
idBN+Y4TmwH+nvPRfE5o4Q==
-----END PRIVATE KEY-----`;
      const invalidCert = 'not a valid certificate';

      expect(() => {
        certManager.validateCertificateContent(validKey, invalidCert);
      }).toThrow('Invalid certificate format');
    });
  });

  describe('getProductionInstructions', () => {
    test('should return production setup instructions', () => {
      const instructions = certManager.getProductionInstructions();
      
      expect(instructions).toContain('PRODUCTION SSL CERTIFICATE SETUP INSTRUCTIONS');
      expect(instructions).toContain('LET\'S ENCRYPT');
      expect(instructions).toContain('COMMERCIAL CA');
      expect(instructions).toContain('certbot');
      expect(instructions).toContain(testKeyPath);
      expect(instructions).toContain(testCertPath);
    });
  });
});