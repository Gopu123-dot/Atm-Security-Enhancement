import os
import sys
import cv2
import base64
import signal
import threading
import time
import atexit
from flask import Flask, render_template, jsonify
from flask_socketio import SocketIO, emit
from ultralytics import YOLO

app = Flask(__name__)
app.config['SECRET_KEY'] = 'atm_security_secret'
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='eventlet')

# Load model
MODEL_PATH = 'runs/detect/atm_security/train_optimized_final/weights/best.pt'
model = YOLO(MODEL_PATH)

# Global variables for camera thread
camera = None
thread = None
thread_lock = threading.Lock()
is_scanning = False
app_running = True  # Flag to cleanly stop the background thread


def cleanup():
    """Release camera and clean up resources on exit."""
    global camera, is_scanning, app_running
    app_running = False
    is_scanning = False
    if camera is not None:
        try:
            camera.release()
        except Exception:
            pass
        camera = None
    cv2.destroyAllWindows()
    print("\n[CLEANUP] Camera released and resources freed.")


# Register cleanup for all exit scenarios
atexit.register(cleanup)


def handle_signal(signum, frame):
    """Handle Ctrl+C and termination signals gracefully."""
    print(f"\n[SIGNAL] Received signal {signum}, shutting down...")
    cleanup()
    sys.exit(0)


signal.signal(signal.SIGINT, handle_signal)
signal.signal(signal.SIGTERM, handle_signal)


def background_thread():
    """Background thread for camera capture and YOLO inference."""
    global is_scanning, camera

    print("[THREAD] Background thread started")

    while app_running:
        if is_scanning:
            if camera is None:
                print("[CAMERA] Opening camera (DirectShow)...")
                try:
                    camera = cv2.VideoCapture(0, cv2.CAP_DSHOW)
                    if not camera.isOpened():
                        print("[CAMERA] Failed to open. Retrying in 1s...")
                        camera = None
                        socketio.sleep(1.0)
                        continue
                    print("[CAMERA] Opened successfully")
                except Exception as e:
                    print(f"[CAMERA] Error opening: {e}")
                    camera = None
                    socketio.sleep(1.0)
                    continue

            try:
                success, frame = camera.read()
                if not success:
                    socketio.sleep(0.1)
                    continue

                # Resize for performance
                h, w = frame.shape[:2]
                if w > 640:
                    scale = 640 / w
                    frame = cv2.resize(frame, (0, 0), fx=scale, fy=scale)

                # YOLO inference
                results = model(frame, conf=0.5, verbose=False)
                result = results[0]
                annotated_frame = result.plot()

                # Check detected classes (0: face, 1: mask, 2: helmet)
                classes = result.boxes.cls.tolist()
                security_status = {
                    'face_detected': 0 in classes,
                    'mask_detected': 1 in classes,
                    'helmet_detected': 2 in classes
                }

                # Encode and send
                encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), 70]
                _, buffer = cv2.imencode('.jpg', annotated_frame, encode_param)
                frame_base64 = base64.b64encode(buffer).decode('utf-8')

                socketio.emit('security_update', {
                    'image': frame_base64,
                    'status': security_status
                })
            except Exception as e:
                print(f"[INFERENCE] Error: {e}")

        else:
            # Release camera when not scanning
            if camera is not None:
                print("[CAMERA] Releasing...")
                try:
                    camera.release()
                except Exception:
                    pass
                camera = None
                print("[CAMERA] Released")

        socketio.sleep(0.03)

    # Final cleanup when thread exits
    if camera is not None:
        try:
            camera.release()
        except Exception:
            pass
        camera = None
        print("[THREAD] Camera released on thread exit")

    print("[THREAD] Background thread stopped")


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/validate_pin', methods=['POST'])
def validate_pin():
    return jsonify({'success': True})


@socketio.on('start_scan')
def handle_start_scan():
    global is_scanning
    is_scanning = True
    print("[SCAN] Security scanning started")


@socketio.on('stop_scan')
def handle_stop_scan():
    global is_scanning
    is_scanning = False
    print("[SCAN] Security scanning stopped")


@socketio.on('connect')
def test_connect():
    global thread
    with thread_lock:
        if thread is None:
            thread = socketio.start_background_task(background_thread)
    print('[SOCKET] Client connected')


if __name__ == '__main__':
    print("=" * 50)
    print("  ATM Security System — Starting on port 5001")
    print("  Press Ctrl+C to stop")
    print("=" * 50)
    try:
        socketio.run(app, debug=False, port=5001, allow_unsafe_werkzeug=True)
    except OSError as e:
        if 'WinError 10048' in str(e) or '10048' in str(e):
            print(f"\n[ERROR] Port 5001 is still in use!")
            print("[FIX]   Run: taskkill /IM python.exe /F")
            print("[FIX]   Then wait 5 seconds and try again.")
        else:
            raise
    finally:
        cleanup()
