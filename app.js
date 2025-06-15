// WebsimSocket for real-time region and asset management
const room = new WebsimSocket();

// Application state
const state = {
    currentUser: null,
    regions: [],
    assets: [],
    onlineUsers: 0
};

// Initialize the application
async function init() {
    try {
        // Initialize WebsimSocket
        await room.initialize();
        
        // Get current user
        state.currentUser = await window.websim.getCurrentUser();
        
        // Subscribe to region updates
        room.collection('region').subscribe(handleRegionUpdates);
        
        // Subscribe to asset updates
        room.collection('asset').subscribe(handleAssetUpdates);
        
        // Subscribe to presence for online count
        room.subscribePresence(handlePresenceUpdate);
        
        // Load initial data
        loadRegions();
        loadAssets();
        
        console.log('Websim Life initialized successfully');
    } catch (error) {
        console.error('Failed to initialize Websim Life:', error);
    }
}

// Region management functions
function handleRegionUpdates(regions) {
    state.regions = regions;
    renderRegions();
}

function loadRegions() {
    const regions = room.collection('region').getList();
    state.regions = regions;
    renderRegions();
}

function renderRegions() {
    const regionGrid = document.getElementById('regionGrid');
    
    if (state.regions.length === 0) {
        regionGrid.innerHTML = `
            <div class="region-card">
                <div class="region-preview">
                    <div class="region-empty">🌍</div>
                </div>
                <div class="region-title">No regions yet</div>
                <div class="region-info">Be the first to claim a region and start building!</div>
            </div>
        `;
        return;
    }
    
    regionGrid.innerHTML = state.regions.map(region => `
        <div class="region-card ${region.assets && region.assets.length > 0 ? 'region-occupied' : ''}" 
             onclick="enterRegion('${region.id}')">
            <div class="region-preview">
                ${region.assets && region.assets.length > 0 ? 
                    `<div style="font-size: 24px;">🏗️</div>` : 
                    `<div class="region-empty">🌱</div>`
                }
            </div>
            <div class="region-title">${region.name}</div>
            <div class="region-info">
                Owner: @${region.username}<br>
                Type: ${region.type}<br>
                ${region.description || 'No description'}
            </div>
            <div class="region-stats">
                <span>Objects: ${region.assets ? region.assets.length : 0}</span>
                <span>Visitors: ${region.visitors || 0}</span>
                <span>${region.is_public ? 'Public' : 'Private'}</span>
            </div>
        </div>
    `).join('');
}

// Create region functionality
function showCreateRegionModal() {
    document.getElementById('createRegionModal').style.display = 'block';
}

function hideCreateRegionModal() {
    document.getElementById('createRegionModal').style.display = 'none';
    document.getElementById('createRegionForm').reset();
}

// Handle region creation form
document.getElementById('createRegionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const formData = new FormData(e.target);
    const regionId = state.currentUser.id;
    const existingRegion = state.regions.find(r => r.id === regionId);

    const regionData = {
        id: regionId, // Use user ID as region ID to enforce one region per user
        name: formData.get('regionName'),
        description: formData.get('regionDescription'),
        type: formData.get('regionType'),
        is_public: formData.get('isPublic') === 'on',
    };

    if (!existingRegion) {
        // Set initial values for new regions
        regionData.visitors = 0;
        regionData.coordinate_x = Math.floor(Math.random() * 1000);
        regionData.coordinate_y = Math.floor(Math.random() * 1000);
    }
    
    try {
        await room.collection('region').upsert(regionData);
        hideCreateRegionModal();
        
        const message = existingRegion 
            ? 'Region updated successfully!' 
            : 'Region claimed successfully! You can now start building.';
        showNotification(message);
    } catch (error) {
        console.error('Failed to create/update region:', error);
        showNotification('Failed to save region. Please try again.', 'error');
    }
});

// Enter region (navigate to builder)
function enterRegion(regionId) {
    const region = state.regions.find(r => r.id === regionId);
    if (!region) return;
    
    // Store current region in session for the builder
    sessionStorage.setItem('currentRegion', JSON.stringify(region));
    
    // Navigate to region builder
    window.location.href = 'builder.html';
}

// Asset management
function handleAssetUpdates(assets) {
    state.assets = assets;
    renderAssets();
}

function loadAssets() {
    const assets = room.collection('asset').getList();
    state.assets = assets;
    renderAssets();
}

function renderAssets() {
    const assetList = document.getElementById('assetList');
    if (!assetList) return;
    
    if (state.assets.length === 0) {
        assetList.innerHTML = '<p>No assets uploaded yet.</p>';
        return;
    }
    
    const userAssets = state.assets.filter(asset => asset.username === state.currentUser?.username);
    
    assetList.innerHTML = userAssets.map(asset => `
        <div class="asset-item" style="display: flex; align-items: center; gap: 10px; padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px; margin-bottom: 10px;">
            <div style="width: 40px; height: 40px; background: rgba(255,255,255,0.1); border-radius: 4px; display: flex; align-items: center; justify-content: center;">
                ${getAssetIcon(asset.type)}
            </div>
            <div style="flex: 1;">
                <div style="font-weight: bold;">${asset.name}</div>
                <div style="font-size: 12px; color: rgba(255,255,255,0.6);">${asset.type} • ${asset.size || 'Unknown size'}</div>
            </div>
            <button onclick="deleteAsset('${asset.id}')" style="background: #ff4444; border: none; color: white; padding: 5px 10px; border-radius: 4px; cursor: pointer;">Delete</button>
        </div>
    `).join('');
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

// Handle asset upload
document.getElementById('assetUpload')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    try {
        // Upload file to websim
        const assetUrl = await websim.upload(file);
        
        // Determine asset type
        let assetType = 'unknown';
        if (file.type.startsWith('image/')) assetType = 'texture';
        else if (file.name.endsWith('.obj') || file.name.endsWith('.dae')) assetType = 'model';
        else if (file.name.endsWith('.lsl') || file.name.endsWith('.js')) assetType = 'script';
        else if (file.type.startsWith('audio/')) assetType = 'sound';
        
        // Create asset record
        const assetData = {
            name: file.name,
            type: assetType,
            url: assetUrl,
            size: file.size,
            mime_type: file.type,
            created_at: new Date().toISOString()
        };
        
        await room.collection('asset').create(assetData);
        
        // Clear file input
        e.target.value = '';
        
        showNotification('Asset uploaded successfully!');
    } catch (error) {
        console.error('Failed to upload asset:', error);
        showNotification('Failed to upload asset. Please try again.', 'error');
    }
});

// Delete asset
async function deleteAsset(assetId) {
    if (!confirm('Are you sure you want to delete this asset?')) return;
    
    try {
        await room.collection('asset').delete(assetId);
        showNotification('Asset deleted successfully!');
    } catch (error) {
        console.error('Failed to delete asset:', error);
        showNotification('Failed to delete asset. Please try again.', 'error');
    }
}

// Presence and online count
function handlePresenceUpdate(presence) {
    const onlineCount = Object.keys(presence).length;
    state.onlineUsers = onlineCount;
    document.getElementById('onlineCount').textContent = onlineCount;
}

// Navigation functions
function showInventory() {
    showNotification('Inventory system coming soon!');
}

function showAssets() {
    document.getElementById('assetModal').style.display = 'block';
}

function hideAssetModal() {
    document.getElementById('assetModal').style.display = 'none';
}

function showProfile() {
    if (state.currentUser) {
        window.open(`https://websim.com/@${state.currentUser.username}`, '_blank');
    }
}

// Utility functions
function showNotification(message, type = 'success') {
    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: ${type === 'error' ? '#ff4444' : '#00ff44'};
        color: white;
        padding: 15px 20px;
        border-radius: 8px;
        z-index: 3000;
        animation: slideIn 0.3s ease;
    `;
    notification.textContent = message;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// Add CSS animations for notifications
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
    }
`;
document.head.appendChild(style);

// Close modals when clicking outside
window.addEventListener('click', (e) => {
    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        if (e.target === modal) {
            modal.style.display = 'none';
        }
    });
});

// Initialize the application when the page loads
window.addEventListener('load', init);

// Make functions globally available for HTML onclick handlers
window.showCreateRegionModal = showCreateRegionModal;
window.hideCreateRegionModal = hideCreateRegionModal;
window.enterRegion = enterRegion;
window.showInventory = showInventory;
window.showAssets = showAssets;
window.hideAssetModal = hideAssetModal;
window.showProfile = showProfile;
window.deleteAsset = deleteAsset;

// Update presence to show user is in the grid
room.initialize().then(() => {
    room.updatePresence({
        location: 'grid',
        timestamp: Date.now()
    });
});