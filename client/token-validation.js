// Token validation and form handling
(function() {
    'use strict';

    // DOM elements
    const form = document.getElementById('tokenForm');
    const tokenInput = document.getElementById('token');
    const submitBtn = document.getElementById('submitBtn');
    const errorMessage = document.getElementById('errorMessage');
    const loading = document.getElementById('loading');

    // Form submission handler
    form.addEventListener('submit', handleFormSubmit);

    // Clear error when user starts typing
    tokenInput.addEventListener('input', clearError);

    /**
     * Handle form submission
     * @param {Event} event - Form submit event
     */
    async function handleFormSubmit(event) {
        event.preventDefault();
        
        const token = tokenInput.value.trim();
        
        // Basic client-side validation
        if (!token) {
            showError('Please enter a token');
            return;
        }

        // Show loading state
        setLoadingState(true);
        clearError();

        try {
            // Validate token with server
            const isValid = await validateToken(token);
            
            if (isValid) {
                // Store validated token for player page usage
                sessionStorage.setItem('accessToken', token);
                sessionStorage.setItem('tokenValidatedAt', Date.now().toString());
                
                // Show success feedback before redirect
                showSuccess('Token validated! Redirecting to player...');
                
                // Small delay to show success message, then redirect
                setTimeout(() => {
                    window.location.href = `/player?token=${encodeURIComponent(token)}`;
                }, 1000);
            } else {
                showError('Invalid token');
            }
        } catch (error) {
            console.error('Token validation error:', error);
            
            // Handle different error types
            if (error.status === 401) {
                showError('Invalid token');
            } else if (error.status === 403) {
                showError('Token not authorized for this stream');
            } else if (error.status === 409) {
                showError('Token is already in use by another client');
            } else if (error.status >= 500) {
                showError('Server error. Please try again later.');
            } else {
                showError('Unable to validate token. Please check your connection.');
            }
        } finally {
            setLoadingState(false);
        }
    }

    /**
     * Validate token with server
     * @param {string} token - Token to validate
     * @returns {Promise<boolean>} - True if token is valid
     */
    async function validateToken(token) {
        const response = await fetch('/validate-token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token: token })
        });

        if (!response.ok) {
            const error = new Error('Token validation failed');
            error.status = response.status;
            
            // Try to get error message from response
            try {
                const errorData = await response.json();
                error.message = errorData.message || error.message;
            } catch (e) {
                // Ignore JSON parsing errors
            }
            
            throw error;
        }

        const data = await response.json();
        return data.success === true;
    }

    /**
     * Show error message
     * @param {string} message - Error message to display
     */
    function showError(message) {
        errorMessage.textContent = message;
        errorMessage.classList.add('show');
        tokenInput.classList.add('error');
        tokenInput.focus();
    }

    /**
     * Clear error message
     */
    function clearError() {
        errorMessage.classList.remove('show');
        errorMessage.style.color = '#e74c3c'; // Reset to error color
        tokenInput.classList.remove('error');
    }

    /**
     * Show success message
     * @param {string} message - Success message to display
     */
    function showSuccess(message) {
        errorMessage.textContent = message;
        errorMessage.style.color = '#27ae60';
        errorMessage.classList.add('show');
        tokenInput.classList.remove('error');
    }

    /**
     * Set loading state
     * @param {boolean} isLoading - Whether to show loading state
     */
    function setLoadingState(isLoading) {
        if (isLoading) {
            loading.classList.add('show');
            submitBtn.disabled = true;
            submitBtn.textContent = 'Validating...';
        } else {
            loading.classList.remove('show');
            submitBtn.disabled = false;
            submitBtn.textContent = 'Access Stream';
        }
    }

    // Handle browser back button
    window.addEventListener('pageshow', function(event) {
        if (event.persisted) {
            // Reset form state when coming back from player page
            setLoadingState(false);
            clearError();
            tokenInput.value = '';
        }
    });

})();

    // Utility functions for token management (can be used by other pages)
    window.TokenManager = {
        /**
         * Get stored token
         * @returns {string|null} - Stored token or null
         */
        getStoredToken: function() {
            return sessionStorage.getItem('accessToken');
        },

        /**
         * Check if token was recently validated (within 1 hour)
         * @returns {boolean} - True if token is recently validated
         */
        isTokenRecentlyValidated: function() {
            const validatedAt = sessionStorage.getItem('tokenValidatedAt');
            if (!validatedAt) return false;
            
            const oneHour = 60 * 60 * 1000; // 1 hour in milliseconds
            const now = Date.now();
            return (now - parseInt(validatedAt)) < oneHour;
        },

        /**
         * Clear stored token
         */
        clearToken: function() {
            sessionStorage.removeItem('accessToken');
            sessionStorage.removeItem('tokenValidatedAt');
        }
    };

    // Auto-redirect if user already has a valid token and tries to access login page
    if (window.location.pathname === '/' || window.location.pathname === '/index.html') {
        const storedToken = window.TokenManager.getStoredToken();
        if (storedToken && window.TokenManager.isTokenRecentlyValidated()) {
            // Auto-redirect to player if token is still valid
            window.location.href = `/player?token=${encodeURIComponent(storedToken)}`;
        }
    }