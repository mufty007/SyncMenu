# SyncMenu print bridge

Local agent that claims `print_jobs` for both **bridge** and **network_escpos** printers.

## Setup

1. In the dashboard go to **Ordering → Print bridge → Create device** and copy the token.
2. Add a printer (Bridge/USB or Network IP).
3. Run:

```bash
cd tools/print-bridge
set SYNC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
set SYNC_SUPABASE_ANON_KEY=your_anon_key
set SYNC_BRIDGE_TOKEN=your_device_token
# Optional USB/COM path for bridge-type printers:
set SYNC_PRINTER_PATH=\\.\COM3
node bridge.js
```

On macOS/Linux, USB devices often appear as `/dev/usb/lp0`. Network printers need `host` + `port` (usually `9100`) on the printer row.

## Browser alternative

Keep `/app/print-station` open on a counter tablet to claim jobs and use the OS print dialog.
