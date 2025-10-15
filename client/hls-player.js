// HLS Player Integration with HLS.js
class HLSPlayer {
    constructor() {
        this.hls = null;
        this.video = null;
        this.token = null;
        this.streamId = null;
        this.isInitialized = false;
    }

    // Initialize the HLS player
    async initialize() {
        try {
            // Get token from URL parameters or localStorage
            this.token = this.getTokenFromURL() || this.getTokenFromStorage();
            
            if (!this.token) {
                throw new Error('No access token found. Please return to the login page.');
            }

            // Validate token and get stream info
            const streamInfo = await this.validateToken(this.token);
            this.streamId = streamInfo.data ? streamInfo.data.streamId : streamInfo.streamId;

            // Initialize HLS.js
            await this.initializeHLS();
            
            // Load the stream
            await this.loadStream();
            
            this.isInitialized = true;
            window.playerAPI.updateStatus('Player initialized successfully', 'success');
            
        } catch (error) {
            console.error('Failed to initialize HLS player:', error);
            window.playerAPI.updateStatus('Failed to initialize player: ' + error.message, 'error');
            
            // Redirect to login page after 3 seconds if token is invalid
            if (error.message.includes('token') || error.message.includes('unauthorized')) {
                setTimeout(() => {
                    window.location.href = '/';
                }, 3000);
            }
        }
    }

    // Initialize HLS.js library
    async initializeHLS() {
        return new Promise((resolve, reject) => {
            // Check if HLS.js is supported
            if (Hls.isSupported()) {
                this.hls = new Hls({
                    debug: false,
                    enableWorker: true,
                    lowLatencyMode: true,
                    backBufferLength: 90
                });

                this.video = document.getElementById('videoPlayer');
                this.hls.attachMedia(this.video);

                // HLS.js event listeners
                this.hls.on(Hls.Events.MEDIA_ATTACHED, () => {
                    console.log('HLS media attached');
                    resolve();
                });

                this.hls.on(Hls.Events.MANIFEST_PARSED, (event, data) => {
                    console.log('HLS manifest parsed, found ' + data.levels.length + ' quality levels');
                    window.playerAPI.updateStatus('Stream ready to play', 'success');
                });

                this.hls.on(Hls.Events.ERROR, (event, data) => {
                    this.handleHLSError(event, data);
                });

                this.hls.on(Hls.Events.FRAG_LOADED, () => {
                    // Fragment loaded successfully - stream is working
                    if (this.video.paused) {
                        window.playerAPI.updateStatus('Stream loaded, ready to play', 'success');
                    }
                });

            } else if (this.video.canPlayType('application/vnd.apple.mpegurl')) {
                // Native HLS support (Safari)
                console.log('Using native HLS support');
                resolve();
            } else {
                reject(new Error('HLS is not supported in this browser'));
            }
        });
    }

    // Load the HLS stream
    async loadStream() {
        try {
            const streamUrl = this.buildStreamURL();
            console.log('Loading stream:', streamUrl);
            
            window.playerAPI.updateStatus('Loading stream...', 'loading');

            if (this.hls) {
                // Use HLS.js
                this.hls.loadSource(streamUrl);
            } else {
                // Use native HLS support
                this.video.src = streamUrl;
            }

        } catch (error) {
            console.error('Failed to load stream:', error);
            window.playerAPI.updateStatus('Failed to load stream: ' + error.message, 'error');
            throw error;
        }
    }

    // Build stream URL with token
    buildStreamURL() {
        if (!this.streamId || !this.token) {
            throw new Error('Missing stream ID or token');
        }

        const baseUrl = window.location.origin;
        return `${baseUrl}/stream/${this.streamId}/playlist.m3u8?token=${encodeURIComponent(this.token)}`;
    }

    // Validate token with server
    async validateToken(token) {
        try {
            const response = await fetch('/validate-token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ token: token })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.message || `Token validation failed (${response.status})`);
            }

            const data = await response.json();
            return data;

        } catch (error) {
            console.error('Token validation error:', error);
            throw new Error('Failed to validate token: ' + error.message);
        }
    }

    // Get token from URL parameters
    getTokenFromURL() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('token');
    }

    // Get token from localStorage
    getTokenFromStorage() {
        return localStorage.getItem('hlsToken');
    }

    // Handle HLS.js errors
    handleHLSError(event, data) {
        console.error('HLS Error:', data);
        
        let errorMessage = 'Stream error occurred';
        let shouldReload = false;

        switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
                errorMessage = 'Network error - check your connection';
                if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
                    errorMessage = 'Failed to load stream manifest - invalid token or stream not found';
                } else if (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR) {
                    errorMessage = 'Failed to load stream segment';
                    shouldReload = true;
                }
                break;
                
            case Hls.ErrorTypes.MEDIA_ERROR:
                errorMessage = 'Media error - trying to recover';
                shouldReload = true;
                break;
                
            case Hls.ErrorTypes.MUX_ERROR:
                errorMessage = 'Stream format error';
                break;
                
            default:
                errorMessage = `Stream error: ${data.details}`;
        }

        window.playerAPI.updateStatus(errorMessage, 'error');

        // Try to recover from recoverable errors
        if (shouldReload && data.fatal === false) {
            console.log('Attempting to recover from HLS error');
            setTimeout(() => {
                if (this.hls) {
                    this.hls.recoverMediaError();
                }
            }, 1000);
        } else if (data.fatal) {
            // Fatal error - destroy and recreate HLS instance
            console.log('Fatal HLS error, reinitializing...');
            this.destroy();
            setTimeout(() => {
                this.initialize();
            }, 2000);
        }
    }

    // Destroy HLS instance
    destroy() {
        if (this.hls) {
            this.hls.destroy();
            this.hls = null;
        }
        this.isInitialized = false;
    }

    // Get current stream info
    getStreamInfo() {
        return {
            token: this.token,
            streamId: this.streamId,
            isInitialized: this.isInitialized,
            isPlaying: this.video && !this.video.paused,
            currentTime: this.video ? this.video.currentTime : 0,
            duration: this.video ? this.video.duration : 0
        };
    }
}

// Initialize HLS player when page loads
let hlsPlayer = null;

document.addEventListener('DOMContentLoaded', async function() {
    // Wait for the base player to initialize first
    setTimeout(async () => {
        try {
            // Check if HLS.js is loaded
            if (typeof Hls === 'undefined') {
                throw new Error('HLS.js library not loaded');
            }

            hlsPlayer = new HLSPlayer();
            await hlsPlayer.initialize();
            
            // Initialize session notifications after HLS player is ready
            if (hlsPlayer.token && window.notificationManager) {
                setTimeout(() => {
                    window.notificationManager.initialize(hlsPlayer.token);
                }, 500);
            }
            
        } catch (error) {
            console.error('Failed to initialize HLS player:', error);
            window.playerAPI.updateStatus('Failed to initialize HLS player: ' + error.message, 'error');
        }
    }, 100);
});

// Handle page unload
window.addEventListener('beforeunload', function() {
    if (hlsPlayer) {
        hlsPlayer.destroy();
    }
});

// Expose HLS player for external access
window.hlsPlayer = hlsPlayer;