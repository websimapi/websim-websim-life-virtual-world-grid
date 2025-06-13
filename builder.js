// WebsimSocket for real-time building
const room = new WebsimSocket();

// Builder state
const builderState = {
    currentRegion: null,
    currentUser: null,
    selectedObject: null,
    currentTool: 'select',
    objects: [],
    assets: []
};

// Three.js scene setup
let scene, camera, renderer, controls;
let raycaster, mouse;
let selectedMesh = null;

// Initialize the builder
async function init() {
    try {
        // Initialize WebsimSocket
        await room.initialize();
        
        // Get current user
        builderState.currentUser = await window.websim.getCurrentUser();
        
        // Load current region from session storage
        const regionData = sessionStorage.getItem('currentRegion');
        if (regionData) {
            builderState.currentRegion = JSON.parse(regionData);
            document.title = `Websim Life - Building in ${builderState.currentRegion.name}`;
        }
        
        // Initialize Three.js scene
        initThreeJS();
        
        // Subscribe to real-time updates
        room.collection('region_object').filter({ region_id: builderState.currentRegion?.id }).subscribe(handleObjectUpdates);
        room.collection('chat_message').filter({ region_id: builderState.currentRegion?.id }).subscribe(handleChatUpdates);
        
        // Load region objects
        loadRegionObjects();
        
        // Load user assets
        loadUserAssets();
        
        // Set up event listeners
        setupEventListeners();
        
        // Update presence
        room.updatePresence({
            location: 'builder',
            region_id: builderState.currentRegion?.id,
            region_name: builderState.currentRegion?.name,
            timestamp: Date.now()
        });
        
        console.log('Builder initialized successfully');
    } catch (error) {
        console.error('Failed to initialize builder:', error);
    }
}

function initThreeJS() {
    // Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB); // Sky blue background instead of dark
    
    // Camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(10, 10, 10);
    camera.lookAt(0, 0, 0);
    
    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('viewport').appendChild(renderer.domElement);
    
    // Controls - Fix the OrbitControls reference
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2;
    controls.target.set(0, 0, 0);
    
    // Lighting
    const ambientLight = new THREE.AmbientLight(0x404040, 0.6);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1.0);
    directionalLight.position.set(50, 50, 50);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 500;
    directionalLight.shadow.camera.left = -100;
    directionalLight.shadow.camera.right = 100;
    directionalLight.shadow.camera.top = 100;
    directionalLight.shadow.camera.bottom = -100;
    scene.add(directionalLight);
    
    // Ground plane (256m x 256m region) - Make it more visible
    const groundGeometry = new THREE.PlaneGeometry(256, 256);
    const groundMaterial = new THREE.MeshLambertMaterial({ 
        color: 0x90EE90, // Light green
        side: THREE.DoubleSide
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;
    scene.add(ground);
    
    // Grid helper - Make it more visible
    const gridHelper = new THREE.GridHelper(256, 32, 0x000000, 0x555555);
    gridHelper.position.y = 0.01; // Slightly above ground to avoid z-fighting
    scene.add(gridHelper);
    
    // Add some reference cubes to show the scene is working
    const cubeGeometry = new THREE.BoxGeometry(2, 2, 2);
    const cubeMaterial = new THREE.MeshLambertMaterial({ color: 0xff6b6b });
    
    for (let i = 0; i < 5; i++) {
        const cube = new THREE.Mesh(cubeGeometry, cubeMaterial);
        cube.position.set(
            (Math.random() - 0.5) * 50,
            1,
            (Math.random() - 0.5) * 50
        );
        cube.castShadow = true;
        cube.receiveShadow = true;
        scene.add(cube);
    }
    
    // Raycaster for object selection
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();
    
    // Start render loop
    animate();
}

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
    
    // Update coordinates display
    const coords = camera.position;
    document.getElementById('coordinates').textContent = 
        `Position: (${coords.x.toFixed(1)}, ${coords.y.toFixed(1)}, ${coords.z.toFixed(1)})`;
}

// Object management
function handleObjectUpdates(objects) {
    builderState.objects = objects;
    updateScene();
}

function loadRegionObjects() {
    if (!builderState.currentRegion?.id) return;
    
    const objects = room.collection('region_object').filter({ region_id: builderState.currentRegion.id }).getList();
    builderState.objects = objects;
    updateScene();
}

function updateScene() {
    // Clear existing objects (except ground and grid)
    const objectsToRemove = [];
    scene.traverse((child) => {
        if (child.userData.isRegionObject) {
            objectsToRemove.push(child);
        }
    });
    objectsToRemove.forEach(obj => scene.remove(obj));
    
    // Add objects from database
    builderState.objects.forEach(objectData => {
        createObjectMesh(objectData);
    });
}

function createObjectMesh(objectData) {
    let geometry, material, mesh;
    
    // Create geometry based on type
    switch (objectData.type) {
        case 'cube':
            geometry = new THREE.BoxGeometry(objectData.scale?.x || 1, objectData.scale?.y || 1, objectData.scale?.z || 1);
            break;
        case 'sphere':
            geometry = new THREE.SphereGeometry(objectData.scale?.x || 1, 32, 32);
            break;
        case 'plane':
            geometry = new THREE.PlaneGeometry(objectData.scale?.x || 1, objectData.scale?.y || 1);
            break;
        default:
            geometry = new THREE.BoxGeometry(1, 1, 1);
    }
    
    // Create material
    material = new THREE.MeshLambertMaterial({ 
        color: objectData.color || 0x00ff88,
        transparent: objectData.alpha < 1,
        opacity: objectData.alpha || 1
    });
    
    // Create mesh
    mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(objectData.position?.x || 0, objectData.position?.y || 0, objectData.position?.z || 0);
    mesh.rotation.set(objectData.rotation?.x || 0, objectData.rotation?.y || 0, objectData.rotation?.z || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    
    // Store object data
    mesh.userData = {
        isRegionObject: true,
        objectId: objectData.id,
        objectData: objectData
    };
    
    scene.add(mesh);
}

// Tool system
function setupEventListeners() {
    // Tool selection
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            setTool(e.target.dataset.tool);
        });
    });
    
    // Mouse events for object interaction
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('mouseup', onMouseUp);
    
    // Asset selection
    document.querySelectorAll('.asset-item').forEach(item => {
        item.addEventListener('click', (e) => {
            const assetType = e.currentTarget.dataset.assetType;
            if (assetType) {
                createPrimitive(assetType);
            }
        });
    });
    
    // Chat input
    const chatInput = document.getElementById('chatInput');
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && e.target.value.trim()) {
            sendChatMessage(e.target.value.trim());
            e.target.value = '';
        }
    });
    
    // Window resize
    window.addEventListener('resize', onWindowResize);
}

function setTool(tool) {
    builderState.currentTool = tool;
    
    // Update tool button states
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    
    // Update cursor or controls based on tool
    controls.enabled = tool === 'select';
}

function onMouseDown(event) {
    if (builderState.currentTool !== 'select') return;
    
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(scene.children);
    
    const regionObjects = intersects.filter(intersect => 
        intersect.object.userData.isRegionObject
    );
    
    if (regionObjects.length > 0) {
        selectObject(regionObjects[0].object);
    } else {
        selectObject(null);
    }
}

function onMouseMove(event) {
    // Handle object manipulation based on current tool
}

function onMouseUp(event) {
    // Handle end of object manipulation
}

function selectObject(mesh) {
    // Deselect previous object
    if (selectedMesh) {
        selectedMesh.material.emissive.setHex(0x000000);
    }
    
    selectedMesh = mesh;
    
    if (mesh) {
        // Highlight selected object
        mesh.material.emissive.setHex(0x444444);
        
        // Update properties panel
        updatePropertiesPanel(mesh.userData.objectData);
    } else {
        // Clear properties panel
        document.getElementById('propertiesContent').innerHTML = '<p>Select an object to edit properties</p>';
    }
}

function updatePropertiesPanel(objectData) {
    const content = document.getElementById('propertiesContent');
    content.innerHTML = `
        <div class="form-group">
            <label>Name</label>
            <input type="text" value="${objectData.name || 'Object'}" onchange="updateObjectProperty('name', this.value)">
        </div>
        <div class="form-group">
            <label>Position X</label>
            <input type="number" step="0.1" value="${objectData.position?.x || 0}" onchange="updateObjectProperty('position.x', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Position Y</label>
            <input type="number" step="0.1" value="${objectData.position?.y || 0}" onchange="updateObjectProperty('position.y', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Position Z</label>
            <input type="number" step="0.1" value="${objectData.position?.z || 0}" onchange="updateObjectProperty('position.z', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Scale X</label>
            <input type="number" step="0.1" min="0.1" value="${objectData.scale?.x || 1}" onchange="updateObjectProperty('scale.x', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Scale Y</label>
            <input type="number" step="0.1" min="0.1" value="${objectData.scale?.y || 1}" onchange="updateObjectProperty('scale.y', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Scale Z</label>
            <input type="number" step="0.1" min="0.1" value="${objectData.scale?.z || 1}" onchange="updateObjectProperty('scale.z', parseFloat(this.value))">
        </div>
        <div class="form-group">
            <label>Color</label>
            <input type="color" value="#${(objectData.color || 0x00ff88).toString(16).padStart(6, '0')}" onchange="updateObjectProperty('color', parseInt(this.value.replace('#', ''), 16))">
        </div>
    `;
}

async function updateObjectProperty(property, value) {
    if (!selectedMesh || !selectedMesh.userData.objectData) return;
    
    const objectData = selectedMesh.userData.objectData;
    
    // Update nested properties
    if (property.includes('.')) {
        const [parent, child] = property.split('.');
        if (!objectData[parent]) objectData[parent] = {};
        objectData[parent][child] = value;
    } else {
        objectData[property] = value;
    }
    
    try {
        await room.collection('region_object').update(objectData.id, objectData);
        
        // Update the mesh immediately for responsiveness
        updateMeshFromData(selectedMesh, objectData);
    } catch (error) {
        console.error('Failed to update object:', error);
    }
}

function updateMeshFromData(mesh, objectData) {
    mesh.position.set(objectData.position?.x || 0, objectData.position?.y || 0, objectData.position?.z || 0);
    mesh.rotation.set(objectData.rotation?.x || 0, objectData.rotation?.y || 0, objectData.rotation?.z || 0);
    mesh.scale.set(objectData.scale?.x || 1, objectData.scale?.y || 1, objectData.scale?.z || 1);
    mesh.material.color.setHex(objectData.color || 0x00ff88);
}

// Create primitive objects
async function createPrimitive(type) {
    const objectData = {
        region_id: builderState.currentRegion.id,
        type: type,
        name: `${type.charAt(0).toUpperCase() + type.slice(1)} Object`,
        position: { x: 0, y: 1, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        color: 0x00ff88,
        alpha: 1,
        created_at: new Date().toISOString()
    };
    
    try {
        await room.collection('region_object').create(objectData);
    } catch (error) {
        console.error('Failed to create object:', error);
    }
}

// Chat system
function handleChatUpdates(messages) {
    const chatMessages = document.getElementById('chatMessages');
    
    // Display last 20 messages
    const recentMessages = messages.slice(-20);
    
    chatMessages.innerHTML = recentMessages.map(msg => `
        <div style="margin-bottom: 5px;">
            <strong style="color: #00d4ff;">@${msg.username}:</strong>
            <span>${msg.message}</span>
        </div>
    `).join('');
    
    // Scroll to bottom
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function sendChatMessage(message) {
    if (!builderState.currentRegion?.id) return;
    
    try {
        await room.collection('chat_message').create({
            region_id: builderState.currentRegion.id,
            message: message,
            timestamp: Date.now()
        });
    } catch (error) {
        console.error('Failed to send chat message:', error);
    }
}

// Save region
async function saveRegion() {
    // This could implement region-wide save functionality
    console.log('Region saved (auto-save is enabled)');
}

// Load user assets
function loadUserAssets() {
    const assets = room.collection('asset').filter({ 
        username: builderState.currentUser?.username 
    }).getList();
    
    const assetList = document.getElementById('assetList');
    const userAssets = assets.map(asset => `
        <div class="asset-item" data-asset-id="${asset.id}">
            ${getAssetIcon(asset.type)} ${asset.name}
        </div>
    `).join('');
    
    // Add user assets after primitives
    assetList.innerHTML = assetList.innerHTML + userAssets;
}

function getAssetIcon(type) {
    const icons = {
        texture: '🖼️',
        model: '🧊',
        script: '📜',
        sound: '🔊',
        animation: '💃'
    };
    return icons[type] || '📄';
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// Initialize the builder when the page loads
window.addEventListener('load', init);

// Handle page unload
window.addEventListener('beforeunload', () => {
    room.updatePresence({
        location: 'offline',
        timestamp: Date.now()
    });
});

// Make functions globally available
window.updateObjectProperty = updateObjectProperty;
window.saveRegion = saveRegion;