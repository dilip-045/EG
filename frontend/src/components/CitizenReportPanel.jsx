import React, { useState } from 'react';
import { api } from '../lib/api.js';

const CATEGORIES = [
  { value: 'DEFORESTATION', label: '🌲 Deforestation', color: '#ef4444' },
  { value: 'WATER_POLLUTION', label: '💧 Water Pollution', color: '#3b82f6' },
  { value: 'ILLEGAL_MINING', label: '⛏️ Illegal Mining', color: '#f59e0b' },
  { value: 'WILDLIFE_THREAT', label: '🐾 Wildlife Threat', color: '#10b981' },
  { value: 'OTHER', label: '📋 Other', color: '#6b7280' }
];

export default function CitizenReportPanel({ onReportSubmitted }) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [form, setForm] = useState({
    reporterName: '',
    reporterEmail: '',
    lat: '',
    lng: '',
    category: 'OTHER',
    description: '',
    imageUrl: ''
  });

  const handleChange = (field, value) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onloadend = () => {
      handleChange('imageUrl', reader.result); // base64
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (!form.lat || !form.lng || !form.description) {
      alert('Please fill in location (lat/lng) and description.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/api/citizen-reports', {
        reporterName: form.reporterName || 'Anonymous',
        reporterEmail: form.reporterEmail,
        location: {
          lat: parseFloat(form.lat),
          lng: parseFloat(form.lng)
        },
        category: form.category,
        description: form.description,
        imageUrl: form.imageUrl || undefined
      });
      
      setSubmitted(true);
      if (onReportSubmitted) onReportSubmitted();
      
      // Reset after 3 seconds
      setTimeout(() => {
        setSubmitted(false);
        setOpen(false);
        setForm({
          reporterName: '',
          reporterEmail: '',
          lat: '',
          lng: '',
          category: 'OTHER',
          description: '',
          imageUrl: ''
        });
      }, 3000);
    } catch (err) {
      alert('Failed to submit report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          bottom: '90px',
          right: '24px',
          zIndex: 9999,
          background: 'linear-gradient(135deg, #ef4444, #f59e0b)',
          color: '#fff',
          border: 'none',
          borderRadius: '50px',
          padding: '14px 24px',
          fontSize: '14px',
          fontWeight: 'bold',
          cursor: 'pointer',
          boxShadow: '0 4px 20px rgba(239,68,68,0.4)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          transition: 'transform 0.2s',
        }}
        onMouseEnter={(e) => (e.target.style.transform = 'scale(1.05)')}
        onMouseLeave={(e) => (e.target.style.transform = 'scale(1)')}
      >
        🚨 Report Issue
      </button>
    );
  }

  return (
    <div style={{
      position: 'fixed',
      bottom: '90px',
      right: '24px',
      zIndex: 9999,
      width: '380px',
      maxHeight: '80vh',
      overflowY: 'auto',
      background: 'rgba(17, 24, 39, 0.97)',
      borderRadius: '16px',
      boxShadow: '0 8px 40px rgba(0,0,0,0.5)',
      padding: '20px',
      color: '#fff',
      fontFamily: 'Inter, system-ui, sans-serif'
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <h3 style={{ margin: 0, fontSize: '16px', background: 'linear-gradient(90deg, #ef4444, #f59e0b)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
          🚨 Report Environmental Issue
        </h3>
        <button onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', color: '#888', fontSize: '18px', cursor: 'pointer' }}>✕</button>
      </div>

      {submitted ? (
        <div style={{ textAlign: 'center', padding: '30px 0' }}>
          <div style={{ fontSize: '48px', marginBottom: '12px' }}>✅</div>
          <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#22c55e' }}>Report Submitted!</div>
          <div style={{ fontSize: '12px', color: '#888', marginTop: '6px' }}>Your report will be verified against satellite data.</div>
        </div>
      ) : (
        <>
          {/* Name */}
          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>Your Name (optional)</label>
            <input
              type="text"
              placeholder="Anonymous"
              value={form.reporterName}
              onChange={(e) => handleChange('reporterName', e.target.value)}
              style={inputStyle}
            />
          </div>

          {/* Email */}
          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>Email (optional)</label>
            <input
              type="email"
              placeholder="your@email.com"
              value={form.reporterEmail}
              onChange={(e) => handleChange('reporterEmail', e.target.value)}
              style={inputStyle}
            />
          </div>

          {/* Location */}
          <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Latitude *</label>
              <input
                type="number"
                step="any"
                placeholder="12.97"
                value={form.lat}
                onChange={(e) => handleChange('lat', e.target.value)}
                style={inputStyle}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Longitude *</label>
              <input
                type="number"
                step="any"
                placeholder="77.59"
                value={form.lng}
                onChange={(e) => handleChange('lng', e.target.value)}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Category */}
          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>Category</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {CATEGORIES.map(cat => (
                <button
                  key={cat.value}
                  onClick={() => handleChange('category', cat.value)}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    border: form.category === cat.value ? `2px solid ${cat.color}` : '1px solid #333',
                    borderRadius: '20px',
                    background: form.category === cat.value ? `${cat.color}22` : 'transparent',
                    color: form.category === cat.value ? cat.color : '#aaa',
                    cursor: 'pointer',
                    fontWeight: form.category === cat.value ? 'bold' : 'normal',
                    transition: 'all 0.2s'
                  }}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Description */}
          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>Description *</label>
            <textarea
              placeholder="Describe what you observed..."
              value={form.description}
              onChange={(e) => handleChange('description', e.target.value)}
              rows={3}
              style={{ ...inputStyle, resize: 'vertical', minHeight: '60px' }}
            />
          </div>

          {/* Image Upload */}
          <div style={{ marginBottom: '16px' }}>
            <label style={labelStyle}>Attach Photo (optional)</label>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              style={{ fontSize: '12px', color: '#888' }}
            />
            {form.imageUrl && (
              <img
                src={form.imageUrl}
                alt="Preview"
                style={{ width: '100%', maxHeight: '120px', objectFit: 'cover', borderRadius: '8px', marginTop: '8px' }}
              />
            )}
          </div>

          {/* Submit */}
          <button
            onClick={handleSubmit}
            disabled={submitting}
            style={{
              width: '100%',
              padding: '12px',
              fontSize: '14px',
              fontWeight: 'bold',
              border: 'none',
              borderRadius: '10px',
              cursor: submitting ? 'wait' : 'pointer',
              background: submitting ? '#555' : 'linear-gradient(135deg, #ef4444, #f59e0b)',
              color: '#fff',
              transition: 'opacity 0.2s'
            }}
          >
            {submitting ? '⏳ Submitting...' : '📤 Submit Report'}
          </button>
        </>
      )}
    </div>
  );
}

const labelStyle = {
  display: 'block',
  fontSize: '11px',
  fontWeight: 'bold',
  color: '#aaa',
  marginBottom: '4px',
  textTransform: 'uppercase',
  letterSpacing: '0.5px'
};

const inputStyle = {
  width: '100%',
  padding: '10px 12px',
  fontSize: '13px',
  background: '#1f2937',
  border: '1px solid #374151',
  borderRadius: '8px',
  color: '#fff',
  outline: 'none',
  boxSizing: 'border-box'
};
