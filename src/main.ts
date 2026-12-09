import { churchtoolsClient } from '@churchtools/churchtools-client';
import { createApp } from 'vue';
import App from './App.vue';
import './style.css';

declare const window: Window & typeof globalThis & { settings?: { base_url?: string } };

const baseUrl = window.settings?.base_url ?? import.meta.env.VITE_BASE_URL ?? window.location.origin;
churchtoolsClient.setBaseUrl(baseUrl);

const username = import.meta.env.VITE_USERNAME;
const password = import.meta.env.VITE_PASSWORD;
if (import.meta.env.MODE === 'development' && username && password) {
    await churchtoolsClient.post('/login', { username, password });
}

createApp(App).mount('#app');
