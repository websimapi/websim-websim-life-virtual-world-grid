(function() {
    // A global registry for all collection handlers to enable real-time updates
    const allCollectionHandlers = {};
    const globalPresence = {};
    const globalPeers = {};

    // Helper to generate simple unique IDs
    const generateId = () => Math.random().toString(36).substr(2, 9);

    // Mock Database using localStorage for data persistence between sessions
    class MockDB {
        constructor() {
            try {
                this.db = JSON.parse(localStorage.getItem('websim_db')) || {};
            } catch (e) {
                console.error("Could not parse Websim mock DB from localStorage", e);
                this.db = {};
            }
        }

        _notify(collectionName) {
            const handlers = allCollectionHandlers[collectionName] || [];
            handlers.forEach(handler => handler._notify());
        }

        getCollection(name) {
            if (!this.db[name]) {
                this.db[name] = {};
            }
            return this.db[name];
        }

        save() {
            localStorage.setItem('websim_db', JSON.stringify(this.db));
        }

        findAll(collectionName) {
            return Object.values(this.getCollection(collectionName));
        }

        insert(collectionName, data) {
            const collection = this.getCollection(collectionName);
            const id = data.id || generateId();
            const record = { ...data, id, created_at: new Date().toISOString(), username: window.websim.currentUser?.username || 'guest' };
            collection[id] = record;
            this.save();
            this._notify(collectionName);
            return record;
        }

        update(collectionName, id, data) {
            const collection = this.getCollection(collectionName);
            if (collection[id]) {
                const originalRecord = collection[id];
                collection[id] = { ...originalRecord, ...data, id };
                this.save();
                this._notify(collectionName);
                return collection[id];
            }
            return null;
        }

        upsert(collectionName, data) {
            const collection = this.getCollection(collectionName);
            const id = data.id;
            if (id && collection[id]) {
                return this.update(collectionName, id, data);
            }
            return this.insert(collectionName, data);
        }

        delete(collectionName, id) {
            const collection = this.getCollection(collectionName);
            if (collection[id]) {
                delete collection[id];
                this.save();
                this._notify(collectionName);
                return true;
            }
            return false;
        }
    }

    const db = new MockDB();

    class CollectionHandler {
        constructor(collectionName, filters = {}) {
            this.collectionName = collectionName;
            this.filters = filters;
            this.subscribers = [];

            if (!allCollectionHandlers[collectionName]) {
                allCollectionHandlers[collectionName] = [];
            }
            allCollectionHandlers[collectionName].push(this);
        }

        _matches(record) {
            return Object.entries(this.filters).every(([key, value]) => {
                const recordValue = key.split('.').reduce((o, i) => (o ? o[i] : undefined), record);
                return recordValue === value;
            });
        }

        _notify() {
            const list = this.getList();
            this.subscribers.forEach(cb => cb(list));
        }
        
        subscribe(callback) {
            this.subscribers.push(callback);
            setTimeout(() => this._notify(), 0);
            return () => {
                this.subscribers = this.subscribers.filter(cb => cb !== callback);
                const handlers = allCollectionHandlers[this.collectionName];
                if (handlers) {
                    allCollectionHandlers[this.collectionName] = handlers.filter(h => h !== this);
                }
            };
        }

        getList() {
            const all = db.findAll(this.collectionName);
            return all.filter(record => this._matches(record));
        }

        async create(data) {
            return db.insert(this.collectionName, data);
        }

        async update(id, data) {
            return db.update(this.collectionName, id, data);
        }
        
        async upsert(data) {
            return db.upsert(this.collectionName, data);
        }
        
        async delete(id) {
            return db.delete(this.collectionName, id);
        }
        
        filter(filters) {
            return new CollectionHandler(this.collectionName, { ...this.filters, ...filters });
        }
    }

    class WebsimSocket {
        constructor() {
            this.presenceSubscribers = [];
            this.peers = globalPeers;
            this.clientId = null;
            
            if(!window.WebsimSocket.instances) {
                window.WebsimSocket.instances = [];
            }
            window.WebsimSocket.instances.push(this);
        }

        async initialize() {
            console.log('Mock WebsimSocket initialized.');
            await window.websim.getCurrentUser(); // Ensure user is "logged in"
            this.clientId = window.websim.currentUser.id;
            return Promise.resolve();
        }

        collection(collectionName) {
            return new CollectionHandler(collectionName);
        }
        
        subscribePresence(callback) {
            this.presenceSubscribers.push(callback);
            setTimeout(() => callback(globalPresence), 0);
            return () => {
                this.presenceSubscribers = this.presenceSubscribers.filter(cb => cb !== callback);
            };
        }
        
        updatePresence(data) {
            const user = window.websim.currentUser;
            if (!user) {
                console.warn("updatePresence called before user was initialized. Call initialize() first.");
                return;
            }
            const userId = user.id;

            if (data.location === 'offline') {
                delete globalPresence[userId];
                delete globalPeers[userId];
            } else {
                 globalPresence[userId] = { ...globalPresence[userId], ...data, userId };
                 if (!globalPeers[userId]) {
                     globalPeers[userId] = {
                         id: userId,
                         username: user.username,
                         avatarUrl: `https://images.websim.com/avatar/${user.username}`
                     };
                 }
            }
           
            if (window.WebsimSocket && window.WebsimSocket.instances) {
                window.WebsimSocket.instances.forEach(instance => {
                     instance.presenceSubscribers.forEach(cb => cb(globalPresence));
                });
            }
        }
    }
    
    window.WebsimSocket = WebsimSocket;

    const mockUser = {
        id: 'user123',
        username: 'dev_user',
        email: 'dev@websim.com'
    };
    
    window.websim = {
        currentUser: null,
        async getCurrentUser() {
            if (!this.currentUser) {
                this.currentUser = mockUser;
            }
            return Promise.resolve(this.currentUser);
        },
        async getCreator() {
            // In this mock, the current user is the creator.
            return this.getCurrentUser();
        },
        async upload(file) {
            console.log(`Mock uploading file: ${file.name}`);
            // Create a blob URL to simulate a file upload for immediate use
            return Promise.resolve(URL.createObjectURL(file));
        }
    };
})();