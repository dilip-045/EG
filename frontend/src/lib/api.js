import axios from 'axios';

export const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

export const api = axios.create({
  baseURL: backendUrl,
});

