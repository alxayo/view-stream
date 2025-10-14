// Session Notification System using Server-Sent Events
class SessionNotificationManager {
    constructor() {
        this.eventSource = null;
        this.token = null;
        this.isConnected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000; // Start with 1 second
    }

    // Initialize the notification system
    initialize(token) {
        this.token = token;
        this.connect();
    }

    // Connect to Server-Sent Events endpoint
    connect() {
        if (!this.token) {
            console.error('Cannot connect to notifications: no token provided');
            return;
        }

        try {
            // Close existing connection
            this.disconnect();

            // Create new EventSource connection
            const url = `/notifications?token=${encodeURIComponent(this.token)}`;
            this.eventSource = new EventSource(url);

            // Connection opened
            this.eventSource.onopen = (event) => {
                console.log('Session notifications connected');
                this.isConnected = true;
                this.reconnectAttempts = 0;
                this.reconnectDelay = 1000;
            };

            // Handle messages
            this.eventSource.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    this.handleNotification(data);
                } catch (error) {
                    console.error('Failed to parse notification message:', error);
                }
            };

            // Handle errors
            this.eventSource.onerror = (event) => {
                console.error('Session notification error:', event);
                this.isConnected = false;
                
                // Attempt to reconnect
                this.handleConnectionError();
            };

            // Handle specific event types
            this.eventSource.addEventListener('session-terminated', (event) => {
                try {
                    const data = JSON.parse(event.data);
                    this.handleSessionTermination(data);
                } catch (error) {
                    console.error('Failed to parse session termination message:', error);
                }
            });

            this.eventSource.addEventListener('session-warning', (event) => {
                try {
                    const data = JSON.parse(event.data);
                    this.handleSessionWarning(data);
                } catch (error) {
                    console.error('Failed to parse session warning message:', error);
                }
            });

        } catch (error) {
            console.error('Failed to connect to session notifications:', error);
            this.handleConnectionError();
        }
    }

    // Handle incoming notifications
    handleNotification(data) {
        console.log('Received notification:', data);

        switch (data.type) {
            case 'session-terminated':
                this.handleSessionTermination(data);
                break;
            case 'session-warning':
                this.handleSessionWarning(data);
                break;
            case 'connection-established':
                console.log('Session notification connection established');
                break;
            default:
                console.log('Unknown notification type:', data.type);
        }
    }

    // Handle session termination
    handleSessionTermination(data) {
        console.log('Session terminated:', data);
        
        const message = data.message || 'Your session has been terminated because your token is being used by another client.';
        
        // Show notification to user
        if (window.playerAPI) {
            window.playerAPI.showNotification(message);
            window.playerAPI.handleSessionTermination(data.reason || 'Token used elsewhere');
        }

        // Stop the stream if HLS player is available
        if (window.hlsPlayer) {
            window.hlsPlayer.destroy();
        }

        // Disconnect from notifications
        this.disconnect();

        // Redirect to login page after a delay
        setTimeout(() => {
            window.location.href = '/?error=session_terminated';
        }, 5000);
    }

    // Handle session warnings
    handleSessionWarning(data) {
        console.log('Session warning:', data);
        
        const message = data.message || 'Warning: Your token may be used by another client soon.';
        
        // Show warning notification
        if (window.playerAPI) {
            window.playerAPI.showNotification(message);
        }
    }

    // Handle connection errors
    handleConnectionError() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            
            console.log(`Attempting to reconnect to session notifications (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
            
            setTimeout(() => {
                this.connect();
            }, this.reconnectDelay);
            
            // Exponential backoff
            this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000);
        } else {
            console.error('Max reconnection attempts reached for session notifications');
            
            if (window.playerAPI) {
                window.playerAPI.updateStatus('Connection to session notifications lost', 'error');
            }
        }
    }

    // Disconnect from notifications
    disconnect() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
        this.isConnected = false;
    }

    // Get connection status
    getStatus() {
        return {
            isConnected: this.isConnected,
            reconnectAttempts: this.reconnectAttempts,
            token: this.token ? '***' + this.token.slice(-4) : null
        };
    }
}

// Fallback notification system using polling
class PollingNotificationManager {
    constructor() {
        this.token = null;
        this.pollInterval = null;
        this.pollDelay = 5000; // Poll every 5 seconds
        this.lastSessionCheck = null;
    }

    // Initialize polling
    initialize(token) {
        this.token = token;
        this.startPolling();
    }

    // Start polling for session status
    startPolling() {
        if (!this.token) {
            console.error('Cannot start polling: no token provided');
            return;
        }

        this.stopPolling();

        this.pollInterval = setInterval(() => {
            this.checkSessionStatus();
        }, this.pollDelay);

        console.log('Started polling for session status');
    }

    // Check session status
    async checkSessionStatus() {
        try {
            const response = await fetch('/session-status', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ token: this.token })
            });

            if (!response.ok) {
                throw new Error(`Session status check failed: ${response.status}`);
            }

            const data = await response.json();
            
            if (data.terminated) {
                this.handleSessionTermination(data);
            } else if (data.warning) {
                this.handleSessionWarning(data);
            }

        } catch (error) {
            console.error('Failed to check session status:', error);
        }
    }

    // Handle session termination
    handleSessionTermination(data) {
        console.log('Session terminated (polling):', data);
        
        const message = data.message || 'Your session has been terminated.';
        
        if (window.playerAPI) {
            window.playerAPI.showNotification(message);
            window.playerAPI.handleSessionTermination(data.reason || 'Session terminated');
        }

        this.stopPolling();

        setTimeout(() => {
            window.location.href = '/?error=session_terminated';
        }, 5000);
    }

    // Handle session warnings
    handleSessionWarning(data) {
        console.log('Session warning (polling):', data);
        
        const message = data.message || 'Warning: Session conflict detected.';
        
        if (window.playerAPI) {
            window.playerAPI.showNotification(message);
        }
    }

    // Stop polling
    stopPolling() {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
    }

    // Get status
    getStatus() {
        return {
            isPolling: !!this.pollInterval,
            pollDelay: this.pollDelay,
            token: this.token ? '***' + this.token.slice(-4) : null
        };
    }
}

// Main notification manager that chooses the best method
class NotificationManager {
    constructor() {
        this.manager = null;
        this.preferSSE = true; // Prefer Server-Sent Events over polling
    }

    // Initialize notifications
    initialize(token) {
        if (!token) {
            console.error('Cannot initialize notifications: no token provided');
            return;
        }

        // Choose notification method based on browser support and preference
        if (this.preferSSE && typeof EventSource !== 'undefined') {
            console.log('Using Server-Sent Events for session notifications');
            this.manager = new SessionNotificationManager();
        } else {
            console.log('Using polling for session notifications');
            this.manager = new PollingNotificationManager();
        }

        this.manager.initialize(token);
    }

    // Disconnect notifications
    disconnect() {
        if (this.manager) {
            if (this.manager.disconnect) {
                this.manager.disconnect();
            } else if (this.manager.stopPolling) {
                this.manager.stopPolling();
            }
        }
    }

    // Get status
    getStatus() {
        return this.manager ? this.manager.getStatus() : { isConnected: false };
    }
}

// Global notification manager instance
window.notificationManager = new NotificationManager();

// Clean up on page unload
window.addEventListener('beforeunload', function() {
    if (window.notificationManager) {
        window.notificationManager.disconnect();
    }
});