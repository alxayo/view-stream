# HLS Streaming Server

A secure HLS streaming server with token-based authentication and concurrent session management.

## Project Structure

```
├── server/          # Node.js server application files
├── client/          # Web client HTML, CSS, and JavaScript files  
├── media/           # HLS manifest (.m3u8) and segment (.ts) files
├── config/          # Token configuration and server settings
├── package.json     # Node.js project configuration
└── README.md        # Project documentation
```

## Prerequisites

- Node.js 16.0.0 or higher
- npm (comes with Node.js)

## Installation

Dependencies have been installed and are ready to use:

```bash
npm install  # Already completed
```

**Installed Dependencies:**
- Express v4.21.2 (HTTP server framework)
- Built-in Node.js modules: https, fs, path

## Usage

```bash
npm start
```

## Development

```bash
npm run dev
```