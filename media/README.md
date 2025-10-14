# HLS Media Files

This directory contains sample HLS (HTTP Live Streaming) media files organized by stream ID.

## Directory Structure

```
media/
├── stream1/          # Basic demo stream (3 segments, 10s each)
│   ├── playlist.m3u8
│   ├── segment0.ts
│   ├── segment1.ts
│   └── segment2.ts
├── stream2/          # Premium content stream (4 segments, 12s each)
│   ├── playlist.m3u8
│   ├── segment0.ts
│   ├── segment1.ts
│   ├── segment2.ts
│   └── segment3.ts
├── stream3/          # Live event stream (5 segments, 8s each)
│   ├── playlist.m3u8
│   ├── segment0.ts
│   ├── segment1.ts
│   ├── segment2.ts
│   ├── segment3.ts
│   └── segment4.ts
└── stream4/          # Admin preview stream (2 segments, 15s each)
    ├── playlist.m3u8
    ├── segment0.ts
    └── segment1.ts
```

## Stream Details

### stream1 - Basic Demo Stream
- **Duration**: 30 seconds (3 × 10s segments)
- **Target Duration**: 10 seconds
- **Use Case**: Basic demonstration and testing
- **Tokens**: demo-token-001, demo-token-002, demo-token-003, test-token-short, guest-access

### stream2 - Premium Content Stream
- **Duration**: 48 seconds (4 × 12s segments)
- **Target Duration**: 12 seconds
- **Use Case**: Premium content with longer segments
- **Tokens**: premium-user-001, premium-user-002, mobile-app-001

### stream3 - Live Event Stream
- **Duration**: 40 seconds (5 × 8s segments)
- **Target Duration**: 8 seconds
- **Use Case**: Live event streaming with shorter segments for lower latency
- **Tokens**: live-event-001

### stream4 - Admin Preview Stream
- **Duration**: 30 seconds (2 × 15s segments)
- **Target Duration**: 15 seconds
- **Use Case**: Internal testing and admin preview
- **Tokens**: admin-preview

## File Format

### Playlist Files (.m3u8)
Standard HLS playlist files following the HTTP Live Streaming specification:
- `#EXTM3U` - Playlist identifier
- `#EXT-X-VERSION:3` - HLS version
- `#EXT-X-TARGETDURATION` - Maximum segment duration
- `#EXT-X-MEDIA-SEQUENCE` - Starting sequence number
- `#EXTINF` - Segment duration and metadata
- `#EXT-X-ENDLIST` - End of playlist marker

### Segment Files (.ts)
MPEG-2 Transport Stream files containing the actual media data. These are sample files created for development and testing purposes.

## Usage

These files are served by the HLS streaming server when clients request content with valid tokens. The server maps stream IDs to these directory structures and serves the appropriate playlist and segment files based on the client's token permissions.

## Production Notes

In a production environment:
- Replace sample .ts files with actual encoded video/audio content
- Use proper video encoding tools (FFmpeg, etc.) to create segments
- Implement dynamic playlist generation for live streams
- Consider CDN integration for better performance
- Add multiple bitrate variants for adaptive streaming