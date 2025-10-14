const fs = require('fs');
const path = require('path');
const ErrorHandler = require('./ErrorHandler');
const Logger = require('./Logger');

class TokenService {
  constructor(tokenFilePath = './config/tokens.json') {
    this.tokenFilePath = path.resolve(tokenFilePath);
    this.tokens = new Map();
    this.fileWatcher = null;
    this.isLoading = false;
    this.errorHandler = new ErrorHandler();
    this.logger = new Logger({ logLevel: process.env.LOG_LEVEL || 'info' });
  }

  /**
   * Initialize the token service by loading tokens and setting up file watching
   */
  async initialize() {
    try {
      await this.loadTokens();
      this.setupFileWatcher();
      this.logger.logTokenEvent('service_initialized', {
        tokenFilePath: this.tokenFilePath,
        tokenCount: this.tokens.size
      });
    } catch (error) {
      const tokenError = this.errorHandler.createTokenServiceError(
        'Failed to initialize TokenService',
        { tokenFilePath: this.tokenFilePath },
        error
      );
      this.errorHandler.logError(tokenError);
      throw tokenError;
    }
  }

  /**
   * Load tokens from the JSON file
   */
  async loadTokens() {
    if (this.isLoading) {
      return;
    }

    this.isLoading = true;
    
    try {
      // Check if file exists
      if (!fs.existsSync(this.tokenFilePath)) {
        this.logger.logTokenEvent('file_not_found', {
          tokenFilePath: this.tokenFilePath,
          action: 'creating_empty_store'
        });
        this.tokens.clear();
        this.isLoading = false;
        return;
      }

      // Read and parse the token file
      let fileContent;
      let tokenData;
      
      try {
        fileContent = fs.readFileSync(this.tokenFilePath, 'utf8');
      } catch (error) {
        throw this.errorHandler.handleFileSystemError(error, 'reading token file', this.tokenFilePath);
      }

      try {
        tokenData = JSON.parse(fileContent);
      } catch (error) {
        throw this.errorHandler.createTokenServiceError(
          'Invalid JSON format in token file',
          { tokenFilePath: this.tokenFilePath },
          error
        );
      }

      // Validate the file structure
      if (!tokenData || typeof tokenData !== 'object') {
        throw this.errorHandler.createTokenServiceError(
          'Token file must contain a valid JSON object',
          { tokenFilePath: this.tokenFilePath }
        );
      }

      if (!tokenData.tokens || typeof tokenData.tokens !== 'object') {
        throw this.errorHandler.createTokenServiceError(
          'Token file must contain a "tokens" object',
          { tokenFilePath: this.tokenFilePath }
        );
      }

      // Clear existing tokens and load new ones
      this.tokens.clear();
      let validTokenCount = 0;
      let invalidTokenCount = 0;
      
      for (const [tokenId, tokenInfo] of Object.entries(tokenData.tokens)) {
        try {
          if (!this.validateTokenStructure(tokenId, tokenInfo)) {
            this.logger.logTokenEvent('invalid_token_skipped', {
              tokenId: tokenId.substring(0, 8) + '...',
              reason: 'invalid_structure'
            });
            invalidTokenCount++;
            continue;
          }

          this.tokens.set(tokenId, {
            streamId: tokenInfo.streamId,
            description: tokenInfo.description || '',
            createdAt: tokenInfo.createdAt ? new Date(tokenInfo.createdAt) : new Date(),
            expiresAt: tokenInfo.expiresAt ? new Date(tokenInfo.expiresAt) : null
          });
          validTokenCount++;
        } catch (error) {
          this.logger.logTokenEvent('token_processing_error', {
            tokenId: tokenId.substring(0, 8) + '...',
            error: error.message
          });
          invalidTokenCount++;
        }
      }

      this.logger.logTokenEvent('tokens_loaded', {
        validTokenCount,
        invalidTokenCount,
        tokenFilePath: this.tokenFilePath
      });
      
    } catch (error) {
      // If it's already a standardized error, re-throw it
      if (error.type) {
        this.errorHandler.logError(error);
        throw error;
      }

      // Create standardized error for unexpected errors
      const tokenError = this.errorHandler.createTokenServiceError(
        'Failed to load tokens',
        { tokenFilePath: this.tokenFilePath },
        error
      );
      this.errorHandler.logError(tokenError);
      
      // Don't clear existing tokens on error - continue with what we have
      throw tokenError;
    } finally {
      this.isLoading = false;
    }
  }

  /**
   * Validate the structure of a token entry
   */
  validateTokenStructure(tokenId, tokenInfo) {
    if (!tokenId || typeof tokenId !== 'string') {
      return false;
    }

    if (!tokenInfo || typeof tokenInfo !== 'object') {
      return false;
    }

    if (!tokenInfo.streamId || typeof tokenInfo.streamId !== 'string') {
      return false;
    }

    // Check expiration if present
    if (tokenInfo.expiresAt) {
      const expirationDate = new Date(tokenInfo.expiresAt);
      if (isNaN(expirationDate.getTime())) {
        console.warn(`Invalid expiration date for token ${tokenId}`);
        return false;
      }
    }

    return true;
  }

  /**
   * Set up file watching for hot-reload of token changes
   */
  setupFileWatcher() {
    // Clean up existing watcher
    if (this.fileWatcher) {
      try {
        fs.unwatchFile(this.tokenFilePath, this.fileWatcher);
      } catch (error) {
        console.warn('Error cleaning up existing file watcher:', error.message);
      }
    }

    try {
      // Create the watcher function
      this.fileWatcher = async (curr, prev) => {
        // Only reload if the file was actually modified
        if (curr.mtime > prev.mtime) {
          this.logger.logTokenEvent('file_changed', {
            tokenFilePath: this.tokenFilePath,
            action: 'reloading_tokens'
          });
          try {
            await this.loadTokens();
            this.logger.logTokenEvent('tokens_reloaded', {
              tokenCount: this.tokens.size
            });
          } catch (error) {
            if (error.type) {
              // Already a standardized error
              this.logger.logTokenEvent('reload_failed', {
                error: error.message,
                errorType: error.type
              });
            } else {
              const reloadError = this.errorHandler.createTokenServiceError(
                'Failed to reload tokens after file change',
                { tokenFilePath: this.tokenFilePath },
                error
              );
              this.errorHandler.logError(reloadError);
            }
          }
        }
      };

      // Watch the token file for changes
      fs.watchFile(this.tokenFilePath, { interval: 1000 }, this.fileWatcher);

      this.logger.logTokenEvent('file_watcher_setup', {
        tokenFilePath: this.tokenFilePath,
        interval: 1000
      });
    } catch (error) {
      const watcherError = this.errorHandler.createTokenServiceError(
        'Failed to set up file watcher',
        { tokenFilePath: this.tokenFilePath },
        error
      );
      this.errorHandler.logError(watcherError);
      // Don't throw - file watching is not critical for basic functionality
    }
  }

  /**
   * Get all loaded tokens (for debugging/admin purposes)
   */
  getAllTokens() {
    return new Map(this.tokens);
  }

  /**
   * Get token count
   */
  getTokenCount() {
    return this.tokens.size;
  }

  /**
   * Check if a token exists
   */
  hasToken(tokenId) {
    return this.tokens.has(tokenId);
  }

  /**
   * Get token information
   */
  getToken(tokenId) {
    return this.tokens.get(tokenId);
  }

  /**
   * Validate a token for a specific stream
   * @param {string} tokenId - The token to validate
   * @param {string} streamId - The stream ID being requested
   * @returns {Object} Validation result with success flag and details
   */
  validateToken(tokenId, streamId) {
    const result = {
      isValid: false,
      token: null,
      error: null,
      streamId: null
    };

    // Check if token ID is provided
    if (!tokenId || typeof tokenId !== 'string') {
      result.error = 'Token is required';
      return result;
    }

    // Check if stream ID is provided
    if (!streamId || typeof streamId !== 'string') {
      result.error = 'Stream ID is required';
      return result;
    }

    // Check if token exists
    const tokenInfo = this.tokens.get(tokenId);
    if (!tokenInfo) {
      result.error = 'Invalid token';
      return result;
    }

    // Check if token has expired
    if (tokenInfo.expiresAt && new Date() > tokenInfo.expiresAt) {
      result.error = 'Token has expired';
      return result;
    }

    // Check if token is associated with the requested stream
    if (tokenInfo.streamId !== streamId) {
      result.error = 'Token not authorized for this stream';
      return result;
    }

    // Token is valid
    result.isValid = true;
    result.token = tokenInfo;
    result.streamId = tokenInfo.streamId;
    
    return result;
  }

  /**
   * Validate token existence without stream association check
   * @param {string} tokenId - The token to validate
   * @returns {Object} Validation result with success flag and details
   */
  validateTokenExists(tokenId) {
    const result = {
      isValid: false,
      token: null,
      error: null,
      streamId: null
    };

    // Check if token ID is provided
    if (!tokenId || typeof tokenId !== 'string') {
      result.error = 'Token is required';
      return result;
    }

    // Check if token exists
    const tokenInfo = this.tokens.get(tokenId);
    if (!tokenInfo) {
      result.error = 'Invalid token';
      return result;
    }

    // Check if token has expired
    if (tokenInfo.expiresAt && new Date() > tokenInfo.expiresAt) {
      result.error = 'Token has expired';
      return result;
    }

    // Token exists and is valid
    result.isValid = true;
    result.token = tokenInfo;
    result.streamId = tokenInfo.streamId;
    
    return result;
  }

  /**
   * Get the stream ID associated with a token
   * @param {string} tokenId - The token to look up
   * @returns {string|null} The stream ID or null if token doesn't exist
   */
  getStreamIdForToken(tokenId) {
    const tokenInfo = this.tokens.get(tokenId);
    return tokenInfo ? tokenInfo.streamId : null;
  }

  /**
   * Get all tokens for a specific stream
   * @param {string} streamId - The stream ID to search for
   * @returns {Array} Array of token IDs associated with the stream
   */
  getTokensForStream(streamId) {
    const streamTokens = [];
    
    for (const [tokenId, tokenInfo] of this.tokens.entries()) {
      if (tokenInfo.streamId === streamId) {
        // Check if token hasn't expired
        if (!tokenInfo.expiresAt || new Date() <= tokenInfo.expiresAt) {
          streamTokens.push(tokenId);
        }
      }
    }
    
    return streamTokens;
  }

  /**
   * Check if a stream has any valid tokens
   * @param {string} streamId - The stream ID to check
   * @returns {boolean} True if stream has at least one valid token
   */
  hasValidTokensForStream(streamId) {
    return this.getTokensForStream(streamId).length > 0;
  }

  /**
   * Clean up resources
   */
  destroy() {
    if (this.fileWatcher) {
      fs.unwatchFile(this.tokenFilePath, this.fileWatcher);
      this.fileWatcher = null;
    }
    this.tokens.clear();
    console.log('TokenService destroyed');
  }
}

module.exports = TokenService;