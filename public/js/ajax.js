/**
 * AJAX Utility Module for Dynamic Web Applications
 * Provides enhanced AJAX functionality with loading states, error handling, and real-time updates
 */

class AjaxManager {
    constructor() {
        this.activeRequests = new Map();
        this.loadingStates = new Map();
        this.eventListeners = new Map();
    }

    /**
     * Enhanced fetch with loading states and error handling
     * @param {string} url - The URL to fetch
     * @param {object} options - Fetch options
     * @param {object} config - Additional configuration
     */
    async request(url, options = {}, config = {}) {
        const requestId = this.generateRequestId();
        const {
            showLoading = true,
            loadingElement = null,
            errorHandler = null,
            successHandler = null,
            timeout = 30000
        } = config;

        // Show loading state
        if (showLoading) {
            this.showLoading(loadingElement);
        }

        // Add request to active requests
        this.activeRequests.set(requestId, { url, options, config });

        try {
            // Create AbortController for timeout
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);

            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();

            // Hide loading state
            if (showLoading) {
                this.hideLoading(loadingElement);
            }

            // Call success handler
            if (successHandler) {
                successHandler(data, response);
            }

            // Remove from active requests
            this.activeRequests.delete(requestId);

            return { data, response };

        } catch (error) {
            // Hide loading state
            if (showLoading) {
                this.hideLoading(loadingElement);
            }

            // Handle errors
            if (errorHandler) {
                errorHandler(error);
            } else {
                this.handleError(error);
            }

            // Remove from active requests
            this.activeRequests.delete(requestId);

            throw error;
        }
    }

    /**
     * GET request with enhanced features
     */
    async get(url, config = {}) {
        return this.request(url, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        }, config);
    }

    /**
     * POST request with enhanced features
     */
    async post(url, data = {}, config = {}) {
        return this.request(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        }, config);
    }

    /**
     * PUT request with enhanced features
     */
    async put(url, data = {}, config = {}) {
        return this.request(url, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        }, config);
    }

    /**
     * DELETE request with enhanced features
     */
    async delete(url, config = {}) {
        return this.request(url, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        }, config);
    }

    /**
     * Show loading state
     */
    showLoading(element = null) {
        if (element) {
            element.classList.add('loading');
            element.innerHTML = '<div class="loading-spinner"></div>Loading...';
        } else {
            // Show global loading overlay
            this.showGlobalLoading();
        }
    }

    /**
     * Hide loading state
     */
    hideLoading(element = null) {
        if (element) {
            element.classList.remove('loading');
        } else {
            this.hideGlobalLoading();
        }
    }

    /**
     * Show global loading overlay
     */
    showGlobalLoading() {
        let overlay = document.getElementById('global-loading-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'global-loading-overlay';
            overlay.innerHTML = `
                <div class="loading-overlay">
                    <div class="loading-spinner"></div>
                    <p>Loading...</p>
                </div>
            `;
            overlay.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.5);
                display: flex;
                justify-content: center;
                align-items: center;
                z-index: 9999;
            `;
            document.body.appendChild(overlay);
        }
        overlay.style.display = 'flex';
    }

    /**
     * Hide global loading overlay
     */
    hideGlobalLoading() {
        const overlay = document.getElementById('global-loading-overlay');
        if (overlay) {
            overlay.style.display = 'none';
        }
    }

    /**
     * Handle AJAX errors
     */
    handleError(error) {
        console.error('AJAX Error:', error);

        // Show user-friendly error message
        this.showNotification(error.message || 'An error occurred', 'error');

        // Handle specific error types
        if (error.name === 'AbortError') {
            this.showNotification('Request timed out', 'warning');
        } else if (error.message.includes('Failed to fetch')) {
            this.showNotification('Network error. Please check your connection.', 'error');
        }
    }

    /**
     * Show notification to user
     */
    showNotification(message, type = 'info') {
        // Remove existing notifications
        const existingNotifications = document.querySelectorAll('.ajax-notification');
        existingNotifications.forEach(notification => notification.remove());

        // Create new notification
        const notification = document.createElement('div');
        notification.className = `ajax-notification ${type}`;
        notification.innerHTML = `
            <span>${message}</span>
            <button onclick="this.parentElement.remove()">×</button>
        `;

        // Style the notification
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 15px 20px;
            border-radius: 5px;
            color: white;
            font-weight: bold;
            z-index: 10000;
            max-width: 400px;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        `;

        // Set color based on type
        const colors = {
            success: '#28a745',
            error: '#dc3545',
            warning: '#ffc107',
            info: '#17a2b8'
        };
        notification.style.backgroundColor = colors[type] || colors.info;

        document.body.appendChild(notification);

        // Auto-remove after 5 seconds
        setTimeout(() => {
            if (notification.parentElement) {
                notification.remove();
            }
        }, 5000);
    }

    /**
     * Update DOM element with new content
     */
    updateElement(selector, content, config = {}) {
        const element = document.querySelector(selector);
        if (!element) {
            console.warn(`Element with selector "${selector}" not found`);
            return;
        }

        const { method = 'replace', animation = true } = config;

        if (animation) {
            element.style.opacity = '0';
            setTimeout(() => {
                switch (method) {
                    case 'replace':
                        element.innerHTML = content;
                        break;
                    case 'append':
                        element.insertAdjacentHTML('beforeend', content);
                        break;
                    case 'prepend':
                        element.insertAdjacentHTML('afterbegin', content);
                        break;
                }
                element.style.opacity = '1';
            }, 150);
        } else {
            switch (method) {
                case 'replace':
                    element.innerHTML = content;
                    break;
                case 'append':
                    element.insertAdjacentHTML('beforeend', content);
                    break;
                case 'prepend':
                    element.insertAdjacentHTML('afterbegin', content);
                    break;
            }
        }
    }

    /**
     * Auto-refresh functionality
     */
    startAutoRefresh(url, selector, interval = 30000, config = {}) {
        const refreshId = this.generateRequestId();

        const refresh = async () => {
            try {
                const { data } = await this.get(url, { showLoading: false });
                this.updateElement(selector, data.html || data.content, config);
            } catch (error) {
                console.error('Auto-refresh error:', error);
            }
        };

        // Initial refresh
        refresh();

        // Set up interval
        const intervalId = setInterval(refresh, interval);

        // Store for cleanup
        this.activeRequests.set(refreshId, { intervalId, url, selector });

        return refreshId;
    }

    /**
     * Stop auto-refresh
     */
    stopAutoRefresh(refreshId) {
        const refreshData = this.activeRequests.get(refreshId);
        if (refreshData && refreshData.intervalId) {
            clearInterval(refreshData.intervalId);
            this.activeRequests.delete(refreshId);
        }
    }

    /**
     * Generate unique request ID
     */
    generateRequestId() {
        return `ajax_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Cancel all active requests
     */
    cancelAllRequests() {
        this.activeRequests.forEach((request, id) => {
            if (request.controller) {
                request.controller.abort();
            }
            if (request.intervalId) {
                clearInterval(request.intervalId);
            }
        });
        this.activeRequests.clear();
        this.hideGlobalLoading();
    }
}

// Create global AJAX instance
const ajax = new AjaxManager();

// Export for use in other modules
window.AjaxManager = AjaxManager;
window.ajax = ajax;
