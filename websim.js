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
            const record = { ...data, id, username: window.websim.currentUser?.username || 'guest' };
            collection[id] = record;
            this.save();
            return record;
        }

        update(collectionName, id, data) {
            const collection = this.getCollection(collectionName);
            if (collection[id]) {
                collection[id] = { ...collection[id], ...data, id };
                this.save();
                return collection[id];
            }
            return null;
        }

        delete(collectionName, id) {
            const collection = this.getCollection(collectionName);
            if (collection[id]) {
                delete collection[id];
                this.save();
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

            // Register this handler for global notifications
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
        
        _notifyAll() {
            const handlers = allCollectionHandlers[this.collectionName] || [];
            handlers.forEach(handler => handler._notify());
        }
        
        subscribe(callback) {
            this.subscribers.push(callback);
            // Notify with initial data asynchronously
            setTimeout(() => this._notify(), 0);
            return () => {
                this.subscribers = this.subscribers.filter(cb => cb !== callback);
            };
        }

        getList() {
            const all = db.findAll(this.collectionName);
            return all.filter(record => this._matches(record));
        }

        async create(data) {
            const newRecord = db.insert(this.collectionName, data);
            this._notifyAll();
            return newRecord;
        }

        async update(id, data) {
            const updatedRecord = db.update(this.collectionName, id, data);
            if (updatedRecord) {
                this._notifyAll();
            }
            return updatedRecord;
        }
        
        async delete(id) {
            const success = db.delete(this.collectionName, id);
            if (success) {
                this._notifyAll();
            }
            return success;
        }
        
        async upsert(data) {
            const id = data.id;
            const collection = db.getCollection(this.collectionName);

            if (id && collection[id]) {
                const updatedRecord = db.update(this.collectionName, id, data);
                if (updatedRecord) {
                    this._notifyAll();
                }
                return updatedRecord;
            } else {
                const newRecord = db.insert(this.collectionName, data);
                this._notifyAll();
                return newRecord;
            }
        }

        filter(filters) {
            // Return a new handler for the filtered query. It will self-register.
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
                 globalPresence[userId] = { ...data, userId };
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