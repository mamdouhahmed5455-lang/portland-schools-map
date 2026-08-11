'use strict';

/**
 * utils.js — Utility functions, formatters, event bus
 * School Infrastructure GIS Dashboard
 */

// ─── Event Bus ────────────────────────────────────────────────────────────────
const EventBus = {
    _listeners: {},
    on(event, fn) {
        if (!this._listeners[event]) this._listeners[event] = [];
        this._listeners[event].push(fn);
    },
    off(event, fn) {
        if (!this._listeners[event]) return;
        this._listeners[event] = this._listeners[event].filter(f => f !== fn);
    },
    emit(event, data) {
        (this._listeners[event] || []).forEach(fn => {
            try { fn(data); } catch (e) { console.error(`EventBus error on "${event}":`, e); }
        });
    }
};

// ─── School Level Color Palette (Exact 12 categories from GeoJSON) ─────────
const SCHOOL_LEVEL_COLORS = {
    'Elementary':                   '#38bdf8', // Light Blue
    'Middle or junior high':        '#f97316', // Orange
    'High school':                  '#ef4444', // Red
    'Administration':               '#64748b', // Slate Gray
    'Skill center or alternative':  '#eab308', // Yellow
    'Preschool or kindergarten':    '#a855f7', // Purple
    'Special education':            '#ec4899', // Pink
    'Various grade levels':         '#14b8a6', // Teal
    'Headstart':                    '#10b981', // Emerald
    'College or university':        '#6366f1', // Indigo
    'Community college':            '#06b6d4', // Cyan
    'Unknown':                      '#94a3b8'  // Neutral Gray
};

// ─── School Level Symbols ─────────────────────────────────────────────────────
const SCHOOL_LEVEL_SYMBOLS = {
    'Elementary':                   'circle',
    'Middle or junior high':        'square',
    'High school':                  'diamond',
    'Headstart':                    'circle',
    'Preschool or kindergarten':    'rounded_square',
    'Various grade levels':         'triangle',
    'Skill center or alternative':  'hexagon',
    'Special education':            'star',
    'Administration':               'cross',
    'College or university':        'pentagon',
    'Community college':            'inverted_triangle',
    'Unknown':                      'circle'
};

// ─── District Categorical Palette (Exact 9 district values) ───────────────────
const DISTRICT_COLORS = {
    'Reynolds':                 '#3b82f6', // Blue
    'Gresham-Barlow':           '#f97316', // Orange
    'David Douglas':            '#10b981', // Green
    'Centennial':               '#a855f7', // Purple
    'Multnomah ESD':            '#eab308', // Yellow
    'Parkrose':                 '#ec4899', // Pink
    'Portland':                 '#06b6d4', // Cyan
    'Archdiocese of Portland':  '#8b5cf6', // Violet
    'No District':              '#94a3b8'  // Slate Gray
};

// ─── Utility Functions ────────────────────────────────────────────────────────
const Utils = (() => {

    /** Debounce a function call */
    function debounce(fn, delay = 300) {
        let timer;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    }

    /** Format lat/lng coordinates for display */
    function formatCoords(lat, lng) {
        const latStr = `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}`;
        const lngStr = `${Math.abs(lng).toFixed(5)}°${lng >= 0 ? 'E' : 'W'}`;
        return `${latStr}  ${lngStr}`;
    }

    /**
     * Calculate approximate map scale ratio from zoom level
     * Uses standard Web Mercator formula for latitude ~45.5°N
     */
    function calculateScale(zoom, lat = 45.51) {
        const EARTH_CIRCUMFERENCE = 40075016.686;
        const TILE_SIZE = 256;
        const DPI = 96;
        const METERS_PER_INCH = 0.0254;
        const metersPerPixel = (EARTH_CIRCUMFERENCE * Math.cos(lat * Math.PI / 180)) / (TILE_SIZE * Math.pow(2, zoom));
        const scale = metersPerPixel / METERS_PER_INCH * DPI;
        return Math.round(scale);
    }

    /** Format scale ratio as "1:X" string */
    function formatScale(zoom, lat = 45.51) {
        const scale = calculateScale(zoom, lat);
        return `1 : ${scale.toLocaleString('en-US')}`;
    }

    /**
     * Format a GeoJSON property key into human-readable label
     * e.g. SCHOOL_ID → School Id, LEVEL_NO → Level No
     */
    function formatFieldLabel(key) {
        return key
            .replace(/_/g, ' ')
            .toLowerCase()
            .replace(/\b\w/g, c => c.toUpperCase());
    }

    /**
     * Format a field value for display, handling special cases
     */
    function formatFieldValue(key, value) {
        if (value === null || value === undefined) return '—';
        const str = String(value).trim();
        if (str === '' || str === ' ') return '—';

        const k = key.toUpperCase();

        // Timestamp fields (milliseconds since epoch)
        if (k === 'UPDATED' && typeof value === 'number' && value > 0) {
            try {
                return new Date(value).toLocaleDateString('en-US', {
                    year: 'numeric', month: 'short', day: 'numeric'
                });
            } catch (_) { return str; }
        }

        // Length/area fields
        if (k.includes('LENGTH') || k.includes('SHAPE_LENGTH')) {
            const n = parseFloat(value);
            if (!isNaN(n)) return `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} m`;
        }
        if (k === 'AREA' || k === 'SHAPE_AREA') {
            const n = parseFloat(value);
            if (!isNaN(n)) return `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })} km²`;
        }

        // Phone numbers — keep as-is
        if (k === 'PHONE') return str;

        // Numeric IDs — show without formatting
        if (['OBJECTID', 'SCHOOL_ID', 'SCHINSTID', 'DISTINSTID', 'NCESSCHID',
             'NCESDISTID', 'SITE_ID', 'HYDRO_ID', 'LEVEL_NO', 'TYPE',
             'DISTNO', 'DIST_NO', 'PRIMARYUSE'].includes(k)) {
            return str;
        }

        return str;
    }

    /** Sanitize string for safe HTML insertion */
    function sanitize(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#x27;');
    }

    /** Classify highway by FTYPE attribute */
    function classifyHighway(ftype) {
        const t = (ftype || '').trim().toUpperCase();
        if (t === 'FWY') return 'freeway';
        if (t === 'HWY') return 'highway';
        if (t === 'BRG') return 'bridge';
        return 'road';
    }

    /** Get color for a school LEVEL value (exact 12 level categories) */
    function getLevelColor(level) {
        if (!level) return SCHOOL_LEVEL_COLORS['Unknown'];
        const trimmed = String(level).trim();
        if (SCHOOL_LEVEL_COLORS[trimmed]) return SCHOOL_LEVEL_COLORS[trimmed];

        const lvl = trimmed.toLowerCase();
        if (lvl.includes('elementary')) return SCHOOL_LEVEL_COLORS['Elementary'];
        if (lvl.includes('middle') || lvl.includes('junior')) return SCHOOL_LEVEL_COLORS['Middle or junior high'];
        if (lvl.includes('high')) return SCHOOL_LEVEL_COLORS['High school'];
        if (lvl.includes('admin')) return SCHOOL_LEVEL_COLORS['Administration'];
        if (lvl.includes('skill') || lvl.includes('alternative')) return SCHOOL_LEVEL_COLORS['Skill center or alternative'];
        if (lvl.includes('preschool') || lvl.includes('kindergarten')) return SCHOOL_LEVEL_COLORS['Preschool or kindergarten'];
        if (lvl.includes('special')) return SCHOOL_LEVEL_COLORS['Special education'];
        if (lvl.includes('various')) return SCHOOL_LEVEL_COLORS['Various grade levels'];
        if (lvl.includes('headstart')) return SCHOOL_LEVEL_COLORS['Headstart'];
        if (lvl.includes('college') || lvl.includes('university')) return SCHOOL_LEVEL_COLORS['College or university'];
        if (lvl.includes('community')) return SCHOOL_LEVEL_COLORS['Community college'];
        return SCHOOL_LEVEL_COLORS['Unknown'];
    }

    /** Get color for a school DISTRICT value (exact 9 district categories) */
    function getDistrictColor(district) {
        if (!district || !String(district).trim()) return DISTRICT_COLORS['No District'];
        const trimmed = String(district).trim();
        return DISTRICT_COLORS[trimmed] || '#94a3b8';
    }

    /** Get color for a rail feature */
    function getRailColor(props) {
        return '#e879f9';
    }

    /** Show a toast notification */
    function showNotification(message, type = 'info', duration = 3000) {
        const existing = document.getElementById('gis-notification');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.id = 'gis-notification';
        toast.style.cssText = `
            position: fixed; top: 20px; right: 20px; z-index: 99999;
            padding: 10px 18px; border-radius: 6px; font-size: 13px;
            font-family: var(--font-ui, sans-serif); font-weight: 500;
            color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            background: ${type === 'success' ? '#10b981' : type === 'error' ? '#ef4444' : type === 'warning' ? '#f59e0b' : '#3b82f6'};
            opacity: 1; transition: opacity 0.4s;
        `;
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 400);
        }, duration);
    }

    /** Copy text to clipboard */
    function copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text);
        }
        const el = document.createElement('textarea');
        el.value = text;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        return Promise.resolve();
    }

    /** Clamp a number between min and max */
    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }

    /** Linear interpolation */
    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    /** Interpolate a value based on zoom level
     * Accepts either:
     *   - Array of [zoom, value] pairs: [[9, 2], [11, 3], [14, 5]]
     *   - Object of {zoom: value}: {9: 2, 11: 3, 14: 5}
     */
    function interpolateZoom(zoom, stops) {
        // Normalize to sorted array of [zoom, value] pairs
        let pairs;
        if (Array.isArray(stops)) {
            pairs = stops.slice().sort((a, b) => a[0] - b[0]);
        } else {
            pairs = Object.entries(stops).map(([k, v]) => [Number(k), v]).sort((a, b) => a[0] - b[0]);
        }

        if (!pairs.length) return 0;
        if (zoom <= pairs[0][0]) return pairs[0][1];
        if (zoom >= pairs[pairs.length - 1][0]) return pairs[pairs.length - 1][1];

        for (let i = 0; i < pairs.length - 1; i++) {
            const [z0, v0] = pairs[i];
            const [z1, v1] = pairs[i + 1];
            if (zoom >= z0 && zoom < z1) {
                const t = (zoom - z0) / (z1 - z0);
                return v0 + (v1 - v0) * t;
            }
        }
        return pairs[0][1];
    }

    /** Get unique values for a property from GeoJSON features */
    function getUniqueValues(features, property) {
        const set = new Set();
        features.forEach(f => {
            const v = f.properties && f.properties[property];
            if (v !== null && v !== undefined && v !== '') {
                set.add(String(v).trim());
            }
        });
        return Array.from(set).sort();
    }

    return {
        debounce, formatCoords, calculateScale, formatScale,
        formatFieldLabel, formatFieldValue, sanitize,
        classifyHighway, getLevelColor, getDistrictColor, getRailColor,
        showNotification, copyToClipboard,
        clamp, lerp, interpolateZoom, getUniqueValues
    };
})();
