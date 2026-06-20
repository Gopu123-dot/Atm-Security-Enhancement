document.addEventListener('DOMContentLoaded', () => {
    const socket = io();

    // UI Elements
    const screens = {
        welcome: document.getElementById('screen-welcome'),
        pin: document.getElementById('screen-pin'),
        scan: document.getElementById('screen-scan'),
        menu: document.getElementById('screen-menu'),
        withdrawal: document.getElementById('screen-withdrawal'),
        balance: document.getElementById('screen-balance'),
        ministatement: document.getElementById('screen-ministatement'),
        pinchange: document.getElementById('screen-pinchange'),
        processing: document.getElementById('screen-processing'),
        dispense: document.getElementById('screen-dispense')
    };

    const btnInsertCard = document.getElementById('btn-insert-card');
    const btnPinEnter = document.getElementById('btn-pin-enter');
    const btnProceed = document.getElementById('btn-proceed');
    const webcamFeed = document.getElementById('webcam-feed');
    const securityAlert = document.getElementById('security-alert');
    const alertMsg = document.getElementById('alert-msg');

    const statusFace = document.getElementById('status-face');
    const statusMask = document.getElementById('status-mask');

    let currentPin = "";

    // Helper: Show Screen
    window.showScreen = function(screenId) {
        Object.values(screens).forEach(s => s && s.classList.remove('active'));
        if (screens[screenId]) screens[screenId].classList.add('active');

        // Handle specific screen triggers
        if (screenId === 'scan') {
            socket.emit('start_scan');
        } else {
            socket.emit('stop_scan');
            // Reset webcam UI
            webcamFeed.classList.remove('active');
            webcamFeed.src = "";
        }

        // Reset PIN when going back to welcome or starting over
        if (screenId === 'welcome' || screenId === 'menu') {
            currentPin = "";
            updatePinDisplay();
            const customAmt = document.getElementById('custom-amount');
            if (customAmt) customAmt.value = '';
        }
    };

    // Step 1: Insert Card
    btnInsertCard.addEventListener('click', () => {
        showScreen('pin');
    });

    // Step 2: PIN Numpad
    document.querySelectorAll('.num').forEach(btn => {
        btn.addEventListener('click', () => {
            if (currentPin.length < 4) {
                currentPin += btn.textContent;
                updatePinDisplay();
            }
        });
    });

    document.querySelector('.btn-clear').addEventListener('click', () => {
        currentPin = "";
        updatePinDisplay();
    });

    function updatePinDisplay() {
        const dots = document.querySelectorAll('.pin-dot');
        dots.forEach((dot, i) => {
            if (i < currentPin.length) dot.classList.add('filled');
            else dot.classList.remove('filled');
        });
    }

    btnPinEnter.addEventListener('click', async () => {
        if (currentPin.length === 4) {
            // Validate via API (Mock)
            const res = await fetch('/api/validate_pin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pin: currentPin })
            });
            const data = await res.json();
            if (data.success) {
                showScreen('scan');
            }
        }
    });

    // Step 3: Security Scan (Real-time)
    socket.on('security_update', (data) => {
        if (!screens.scan.classList.contains('active')) return;

        // Show feed once data starts arriving
        if (!webcamFeed.classList.contains('active')) {
            webcamFeed.classList.add('active');
        }

        // Update webcam image
        webcamFeed.src = 'data:image/jpeg;base64,' + data.image;

        const { face_detected, mask_detected, helmet_detected } = data.status;

        // Update status items
        if (face_detected) statusFace.classList.add('active');
        else statusFace.classList.remove('active');

        // Handle Alerts
        let alertActive = false;
        if (mask_detected) {
            alertMsg.textContent = "PLEASE REMOVE MASK";
            securityAlert.classList.remove('hidden');
            alertActive = true;
        } else if (helmet_detected) {
            alertMsg.textContent = "PLEASE REMOVE HELMET";
            securityAlert.classList.remove('hidden');
            alertActive = true;
        } else {
            securityAlert.classList.add('hidden');
        }

        // Enable/Disable Proceed Button
        if (face_detected && !mask_detected && !helmet_detected) {
            btnProceed.classList.remove('disabled');
            btnProceed.disabled = false;
        } else {
            btnProceed.classList.add('disabled');
            btnProceed.disabled = true;
        }
    });

    // Step 4: Final Proceed
    btnProceed.addEventListener('click', () => {
        showScreen('menu');
    });

    // Withdrawal Logic
    document.querySelectorAll('.amt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            processWithdrawal();
        });
    });

    const btnWithdrawCustom = document.getElementById('btn-withdraw-custom');
    if (btnWithdrawCustom) {
        btnWithdrawCustom.addEventListener('click', () => {
            const amt = document.getElementById('custom-amount').value;
            if (amt && amt > 0 && amt % 100 === 0) {
                processWithdrawal();
            } else {
                alert('Please enter a valid amount in multiples of 100');
            }
        });
    }

    function processWithdrawal() {
        showScreen('processing');
        setTimeout(() => {
            showScreen('dispense');
        }, 2500);
    }

    // Utility: Update Time
    setInterval(() => {
        const now = new Date();
        document.getElementById('system-time').textContent = now.toLocaleTimeString();
    }, 1000);
});
