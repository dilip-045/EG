import React, { useState, useRef, useEffect } from 'react';
import { api } from '../lib/api';

export default function Chatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    { role: 'system', text: 'Hi! I am EcoGuard AI. Ask me about environmental risks or alerts!' }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = { role: 'user', text: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.post('/api/chat', { message: input });
      setMessages(prev => [...prev, { role: 'ai', text: res.data.reply }]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'system', text: 'Error connecting to AI service.' }]);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) {
    return (
      <button 
        className="chatbot-toggle"
        onClick={() => setIsOpen(true)}
        style={{
          position: 'fixed', bottom: '20px', right: '20px', 
          backgroundColor: '#2563eb', color: 'white', border: 'none',
          padding: '16px', borderRadius: '50%', cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(0,0,0,0.3)', zIndex: 1000
        }}
      >
        💬 
      </button>
    );
  }

  return (
    <div className="chatbot-window" style={{
      position: 'fixed', bottom: '80px', right: '20px', width: '300px',
      backgroundColor: 'white', border: '1px solid #ccc', borderRadius: '8px',
      display: 'flex', flexDirection: 'column', height: '400px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.2)', zIndex: 1000, overflow: 'hidden'
    }}>
      <div style={{
        backgroundColor: '#2563eb', color: 'white', padding: '12px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center'
      }}>
        <div style={{ fontWeight: 'bold' }}>EcoGuard AI Assistant</div>
        <button onClick={() => setIsOpen(false)} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}>✖</button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: '#f8fafc' }}>
        {messages.map((m, i) => (
          <div key={i} style={{
            alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
            backgroundColor: m.role === 'user' ? '#e2e8f0' : (m.role === 'system' ? '#fecaca' : '#dbeafe'),
            padding: '8px 12px', borderRadius: '8px', maxWidth: '85%',
            fontSize: '13px', color: '#1e293b'
          }}>
            {m.text}
          </div>
        ))}
        {loading && <div style={{ fontSize: '13px', color: '#64748b' }}>EcoGuard AI is typing...</div>}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', borderTop: '1px solid #e2e8f0' }}>
        <input 
          value={input} 
          onChange={e => setInput(e.target.value)}
          placeholder="Ask me anything..."
          style={{ flex: 1, padding: '12px', border: 'none', outline: 'none' }}
        />
        <button type="submit" disabled={loading} style={{
          padding: '12px', backgroundColor: '#f1f5f9', border: 'none',
          color: '#2563eb', cursor: 'pointer', fontWeight: 'bold'
        }}>
          Send
        </button>
      </form>
    </div>
  );
}
