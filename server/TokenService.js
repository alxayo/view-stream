const fs = require('fs');
const path = require('path');

class TokenService {
  constructor(tokenFilePath = './config/tokens.json') {
    this.tokenFilePath = path.resolve(tokenFilePath);
    this.tokens = new Map();
    this.fileWatcher = null;
    this.isLoading = false;
  }

  /**
   * Initialize the token service by loading tokens and setting up file watching
   */
  async initialize() {
    try {
      await this.loadTokens();
      this.setupFileWatcher();
      console.log('TokenService initialized successfully');
    } catch (error) {
      console.error('Failed to initialize TokenService:', error.message);
      throw error;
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
        console.warn(`Token file not found at ${this.tokenFilePath}. Creating empty token store.`);
        this.tokens.clear();
        this.isLoading = false;
        return;
      }

      // Read and parse the token file
      const fileContent = fs.readFileSync(this.tokenFilePath, 'utf8');
      const tokenData = JSON.parse(fileContent);

      // Validate the file structure
      if (!tokenData || typeof tokenData !== 'object') {
        throw new Error('Token file must contain a valid JSON object');
      }

      if (!tokenData.tokens || typeof tokenData.tokens !== 'object') {
        throw new Error('Token file must contain a "tokens" object');
      }

      // Clear existing tokens and load new ones
      this.tokens.clear();
      
      for (const [tokenId, tokenInfo] of Object.entries(tokenData.tokens)) {
        if (!this.validateTokenStructure(tokenId, tokenInfo)) {
          console.warn(`Skipping invalid token: ${tokenId}`);
          continue;
        }

        this.tokens.set(tokenId, {
          streamId: tokenInfo.streamId,
          description: tokenInfo.description || '',
          createdAt: tokenInfo.createdAt ? new Date(tokenInfo.createdAt) : new Date(),
          expiresAt: tokenInfo.expiresAt ? new Date(tokenInfo.expiresAt) : null
        });
      }

      console.log(`Loaded ${this.tokens.size} tokens from ${this.tokenFilePath}`);
      
    } catch (error) {
      if (error instanceof SyntaxError) {
        console.error(`Malformed JSON in token file ${this.tokenFilePath}:`, error.message);
      } else {
        console.error(`Error loading tokens from ${this.tokenFilePath}:`, error.message);
      }
      
      // Don't clear existing tokens on error - continue with what we have
      throw error;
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
      fs.unwatchFile(this.tokenFilePath, this.fileWatcher);
    }

    try {
      // Create the watcher function
      this.fileWatcher = async (curr, prev) => {
        // Only reload if the file was actually modified
        if (curr.mtime > prev.mtime) {
          console.log('Token file changed, reloading tokens...');
          try {
            await this.loadTokens();
            console.log('Tokens reloaded successfully');
          } catch (error) {
            console.error('Failed to reload tokens after file change:', error.message);
          }
        }
      };

      // Watch the token file for changes
      fs.watchFile(this.tokenFilePath, { interval: 1000 }, this.fileWatcher);

      console.log(`File watcher set up for ${this.tokenFilePath}`);
    } catch (error) {
      console.error('Failed to set up file watcher:', error.message);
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