// 3D全息手势菜单 - 修复版
let camera, scene, renderer;
let menuItems = [];
let virtualCursor;
let shoppingCart = [];
let conveyorSpeed = 0.5;
let selectedItemForCart = null;
let selectedQuantity = 1;

let gestureState = {
    leftHand: null,
    rightHand: null,
    pointerX: 0,
    pointerY: 0,
    isPinching: false,
    wasPinching: false,
    hoveredItem: null
};

// 菜单数据 - 包含图片和备用颜色
const menuData = [
    { name: '龙虾意面', price: '¥128', priceValue: 128, image: 'lobster_pasta.png', color: '#ff6b6b', description: '新鲜龙虾配经典意式面' },
    { name: '和牛牛排', price: '¥298', priceValue: 298, image: 'wagyu_steak.png', color: '#4ecdc4', description: 'A5级日本和牛，炭火烤制' },
    { name: '松露披萨', price: '¥88', priceValue: 88, image: 'truffle_pizza.png', color: '#ffe66d', description: '黑松露与马苏里拉的完美结合' },
    { name: '三文鱼刺身', price: '¥168', priceValue: 168, image: 'salmon_sashimi.png', color: '#ff89a9', description: '挪威进口三文鱼，现切刺身' },
    { name: '鹅肝慕斯', price: '¥218', priceValue: 218, image: 'foie_gras.png', color: '#a8e6cf', description: '法式鹅肝搭配无花果酱' },
    { name: '提拉米苏', price: '¥58', priceValue: 58, image: 'tiramisu.png', color: '#b4a7d6', description: '经典意式甜品，入口即化' }
];

async function init() {
    try {
        await initWebcam();
        initThreeJS();
        await createMenu(); // 等待菜单创建完成（包括图片加载）
        createVirtualCursor();
        animate();
        initHandTracking().catch(e => console.error(e));
        setTimeout(() => {
            document.getElementById('loadingOverlay').classList.add('hidden');
            updateStatus('active', '系统就绪');
        }, 500);
    } catch (error) {
        console.error(error);
        alert('初始化失败，请检查摄像头权限');
    }
}

async function initWebcam() {
    const video = document.getElementById('webcam');
    const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720, facingMode: 'user' },
        audio: false
    });
    video.srcObject = stream;
    return new Promise(r => {
        video.onloadedmetadata = () => {
            video.play();
            r();
        };
    });
}

async function initHandTracking() {
    const video = document.getElementById('webcam');
    const canvas = document.getElementById('handCanvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const hands = new Hands({
        locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
    });
    hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 1,
        minDetectionConfidence: 0.7,
        minTrackingConfidence: 0.7
    });
    hands.onResults(r => onHandsResults(r, ctx));

    const cam = new Camera(video, {
        onFrame: async () => await hands.send({ image: video }),
        width: 1280,
        height: 720
    });
    cam.start();
    return new Promise(r => setTimeout(r, 1500));
}

function onHandsResults(results, ctx) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        results.multiHandLandmarks.forEach((landmarks, i) => {
            const label = results.multiHandedness[i].label;
            // 交换修正镜像: MediaPipe Left = 用户右手
            if (label === 'Left') {
                gestureState.rightHand = landmarks;
            } else {
                gestureState.leftHand = landmarks;
            }
            drawHand(ctx, landmarks);
        });
        processGestures();
    } else {
        gestureState.leftHand = null;
        gestureState.rightHand = null;
        gestureState.isPinching = false;
        updateGestureStatus('等待手势');
    }
}

function drawHand(ctx, lms) {
    const c = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [0, 17], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20]];
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.8)';
    ctx.lineWidth = 3;
    c.forEach(([s, e]) => {
        ctx.beginPath();
        ctx.moveTo(lms[s].x * ctx.canvas.width, lms[s].y * ctx.canvas.height);
        ctx.lineTo(lms[e].x * ctx.canvas.width, lms[e].y * ctx.canvas.height);
        ctx.stroke();
    });
    lms.forEach(lm => {
        ctx.beginPath();
        ctx.arc(lm.x * ctx.canvas.width, lm.y * ctx.canvas.height, 4, 0, 2 * Math.PI);
        ctx.fillStyle = 'rgba(168, 85, 247, 0.9)';
        ctx.fill();
    });
}

function processGestures() {
    const hand = gestureState.rightHand || gestureState.leftHand;
    if (!hand) return;

    const indexTip = hand[8];
    const thumbTip = hand[4];

    // 更新指针位置
    updatePointer(indexTip);

    // 计算捏合距离
    const dist = Math.sqrt(Math.pow(indexTip.x - thumbTip.x, 2) + Math.pow(indexTip.y - thumbTip.y, 2));
    const isPinching = dist < 0.08;
    const justPinched = isPinching && !gestureState.wasPinching;

    // 1. 尝试与DOM元素交互 (按钮)
    const cursorEl = document.querySelector('.virtual-cursor');
    // 临时隐藏光标以获取下方的元素
    if (cursorEl) cursorEl.style.display = 'none';

    // 将归一化坐标转换为屏幕坐标 (注意X轴翻转)
    const screenX = (1 - indexTip.x) * window.innerWidth;
    const screenY = indexTip.y * window.innerHeight;

    const elementBelow = document.elementFromPoint(screenX, screenY);
    if (cursorEl) cursorEl.style.display = 'block';

    let isHoveringUI = false;

    if (elementBelow) {
        // 检查是否是按钮或其子元素
        const btn = elementBelow.closest('button');
        if (btn) {
            isHoveringUI = true;
            btn.style.transform = 'scale(1.1)'; // 悬停反馈

            if (justPinched) {
                btn.click(); // 触发点击
                createClickEffect(screenX, screenY);
            }
        }
    }

    // 2. 如果没有悬停在UI上，则尝试与3D菜单交互
    if (!isHoveringUI && justPinched && gestureState.hoveredItem && !document.querySelector('.selection-popup.show')) {
        selectItem(gestureState.hoveredItem);
    }

    gestureState.wasPinching = isPinching;
    updateGestureStatus(isPinching ? '捏合 - 点击/选择' : `传送带: ${(conveyorSpeed * 100).toFixed(0)}%`);
}

function updatePointer(indexTip) {
    // 修正：X坐标镜像翻转 (1 - x)
    const x = (1 - indexTip.x) * window.innerWidth;
    const y = indexTip.y * window.innerHeight;

    if (virtualCursor) {
        virtualCursor.style.left = x + 'px';
        virtualCursor.style.top = y + 'px';
        virtualCursor.classList.toggle('pinching', gestureState.isPinching);
    }

    // 更新3D射线检测坐标
    gestureState.pointerX = (x / window.innerWidth) * 2 - 1;
    gestureState.pointerY = -(y / window.innerHeight) * 2 + 1;

    checkHover();
}

function createClickEffect(x, y) {
    const ripple = document.createElement('div');
    ripple.style.position = 'absolute';
    ripple.style.left = x + 'px';
    ripple.style.top = y + 'px';
    ripple.style.width = '20px';
    ripple.style.height = '20px';
    ripple.style.background = 'rgba(255, 255, 255, 0.5)';
    ripple.style.borderRadius = '50%';
    ripple.style.transform = 'translate(-50%, -50%)';
    ripple.style.pointerEvents = 'none';
    ripple.style.animation = 'ripple 0.5s ease-out';
    document.body.appendChild(ripple);

    // 添加动画样式
    if (!document.getElementById('ripple-style')) {
        const style = document.createElement('style');
        style.id = 'ripple-style';
        style.textContent = `
            @keyframes ripple {
                0% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
                100% { transform: translate(-50%, -50%) scale(3); opacity: 0; }
            }
        `;
        document.head.appendChild(style);
    }

    setTimeout(() => ripple.remove(), 500);
}

function checkHover() {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(gestureState.pointerX, gestureState.pointerY), camera);
    const intersects = raycaster.intersectObjects(menuItems.map(i => i.mesh));

    menuItems.forEach(item => item.mesh.scale.set(1, 1, 1));

    if (intersects.length > 0) {
        const item = menuItems.find(i => i.mesh === intersects[0].object);
        if (item) {
            gestureState.hoveredItem = item;
            item.mesh.scale.set(1.3, 1.3, 1);
        }
    } else {
        gestureState.hoveredItem = null;
    }
}

function selectItem(item) {
    console.log('选中:', item.data.name);
    selectedItemForCart = item.data;
    selectedQuantity = 1;

    const popup = document.getElementById('selectionPopup');
    document.getElementById('popupTitle').textContent = item.data.name;
    document.getElementById('popupPrice').textContent = item.data.price;
    document.getElementById('popupDesc').textContent = item.data.description;
    document.getElementById('quantityDisplay').textContent = '1';
    popup.classList.add('show');
}

function changeQuantity(delta) {
    selectedQuantity = Math.max(1, Math.min(99, selectedQuantity + delta));
    document.getElementById('quantityDisplay').textContent = selectedQuantity;
}

function confirmAddToCart() {
    if (selectedItemForCart) {
        const existingItemIndex = shoppingCart.findIndex(cartItem => cartItem.name === selectedItemForCart.name);
        if (existingItemIndex !== -1) {
            // Item exists, update quantity
            shoppingCart[existingItemIndex].quantity = selectedQuantity;
        } else {
            // Item is new, add with selected quantity
            shoppingCart.push({ ...selectedItemForCart, quantity: selectedQuantity });
        }
        updateCartDisplay();
        cancelSelection();
    }
}

function cancelSelection() {
    document.getElementById('selectionPopup').classList.remove('show');
    selectedItemForCart = null;
    selectedQuantity = 1;
}

function initThreeJS() {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 5;
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.getElementById('threejs-container').appendChild(renderer.domElement);
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
}

async function createMenu() {
    const loader = new THREE.TextureLoader();
    const spacing = 3;
    const startX = -9;

    for (let i = 0; i < menuData.length; i++) {
        const data = menuData[i];
        const group = new THREE.Group();

        let material;
        try {
            const texture = await new Promise((resolve) => {
                loader.load(
                    './' + data.image,
                    (tex) => resolve(tex),
                    undefined,
                    (err) => { console.error('Texture loading error:', err); resolve(null); }
                );
            });

            if (texture) {
                // Re-applying color space fix for image display
                texture.colorSpace = THREE.SRGBColorSpace;
                material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
            } else {
                // 如果图片加载失败，使用颜色
                material = new THREE.MeshBasicMaterial({ color: data.color, side: THREE.DoubleSide });
            }
        } catch (e) {
            material = new THREE.MeshBasicMaterial({ color: data.color, side: THREE.DoubleSide });
        }

        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(2, 2),
            material
        );
        group.add(mesh);

        const label = createLabel(data);
        label.position.y = -1.5;
        group.add(label);

        group.position.set(startX + i * spacing, 0, 0);
        scene.add(group);

        menuItems.push({ mesh, group, data, initialX: startX + i * spacing });
    }
}

function createLabel(data) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(10, 14, 39, 0.9)';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px Orbitron';
    ctx.textAlign = 'center';
    ctx.fillText(data.name, 256, 50);
    ctx.fillStyle = '#06b6d4';
    ctx.font = 'bold 48px Orbitron';
    ctx.fillText(data.price, 256, 105);

    return new THREE.Mesh(
        new THREE.PlaneGeometry(2, 0.5),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true })
    );
}

function addToCart(item) {
    // This function is now only used by confirmAddToCart, which handles quantity.
    // However, if it's called elsewhere, we should ensure it handles quantity correctly.
    // The original code was flawed. I will redefine it to handle a single item addition.
    const existingItem = shoppingCart.find(cartItem => cartItem.name === item.name);
    if (existingItem) {
        existingItem.quantity += 1;
    } else {
        shoppingCart.push({ ...item, quantity: 1 });
    }
    updateCartDisplay();
}

function removeFromCart(index) {
    shoppingCart.splice(index, 1);
    updateCartDisplay();
}

function clearCart() {
    shoppingCart = [];
    updateCartDisplay();
}

function updateCartDisplay() {
    const container = document.getElementById('cartItems');
    const totalEl = document.getElementById('totalPrice');

    let total = 0;
    container.innerHTML = '';

    if (shoppingCart.length === 0) {
        container.innerHTML = '<p class="cart-empty">购物篮是空的</p>';
        totalEl.textContent = '¥0';
        return;
    }

    shoppingCart.forEach((item, idx) => {
        const div = document.createElement('div');
        div.className = 'cart-item';
        // Display quantity and subtotal
        div.innerHTML = `
            <div class="cart-item-info">
                <div class="cart-item-name">${item.name}</div>
                <div class="cart-item-quantity">x${item.quantity}</div>
                <div class="cart-item-price">${item.price}</div>
                <div class="cart-item-subtotal">¥${(item.priceValue * item.quantity).toFixed(0)}</div>
            </div>
            <div class="cart-item-remove" onclick="removeFromCart(${idx})">×</div>
        `;
        container.appendChild(div);
        total += item.priceValue * item.quantity;
    });
    totalEl.textContent = `¥${total}`;
}

function createVirtualCursor() {
    virtualCursor = document.createElement('div');
    virtualCursor.className = 'virtual-cursor';
    document.body.appendChild(virtualCursor);
}

function updateStatus(state, text) {
    const dot = document.querySelector('.status-dot');
    if (state === 'active') dot.classList.add('active');
    document.getElementById('statusText').textContent = text;
}

function updateGestureStatus(text) {
    document.getElementById('gestureStatus').textContent = text;
}

function animate() {
    requestAnimationFrame(animate);
    const time = Date.now() * 0.001;
    menuItems.forEach((item, idx) => {
        item.group.position.x += conveyorSpeed * 0.016;
        if (item.group.position.x > 10) item.group.position.x = -10;
        item.group.position.y = Math.sin(time + idx) * 0.1;
    });
    renderer.render(scene, camera);
}

window.addEventListener('load', init);
