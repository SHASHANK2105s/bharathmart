/**
 * Generator script for Technopac_CRM_Tasks_Done_2026-10-10.xlsx
 * Comprehensive log of all tasks completed on 2026-10-10
 */

const path = require('path');
const fs = require('fs');
const xlsx = require('xlsx');

const tasks = [
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Hero Carousel – 16:9 Banner Asset Containment',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / UI Architecture',
    'Files Modified / Created': 'public/hrms.html',
    'Verification / Evidence': 'Carousel rendered at 460px max-height with object-fit: contain; zero graphic cropping across viewports',
    'Detailed Description & Business Impact': 'Configured 16:9 uncropped banner containment with dark navy backdrop (#0b1320) so corporate flyer artwork and text render completely without cutoff.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Global Header and Sticky Ticker Cleanup',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Layout Cleanup',
    'Files Modified / Created': 'public/hrms.html, public/js/hrms-app.js',
    'Verification / Evidence': 'Global top header and bottom celebration ticker removed cleanly',
    'Detailed Description & Business Impact': 'Removed redundant global top header and sticky bottom ticker to maximize vertical screen real estate for the Sales Engineer portal.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Hero Carousel Auto-Rotation Optimization',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Interactive UX',
    'Files Modified / Created': 'public/js/hrms-app.js',
    'Verification / Evidence': '6s auto-advance and 7s hover-resume verified',
    'Detailed Description & Business Impact': 'Tuned hero carousel auto-advance interval to 6 seconds with automatic pause on hover and 7-second idle resume.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'Sales Engineer Dashboard Layout Optimization',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Dashboard UI',
    'Files Modified / Created': 'public/hrms.html',
    'Verification / Evidence': 'Above-the-fold layout verified at 1440x900',
    'Detailed Description & Business Impact': 'Adjusted carousel width and card spacing so the Celebrating Our People header sits above the fold and cards reveal smoothly on scroll.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Celebrations Showcase Responsive Layout',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Responsive CSS',
    'Files Modified / Created': 'public/hrms.html, public/js/hrms-app.js',
    'Verification / Evidence': 'Verified across 1440px, 1024px, and 390px viewports with 96px bottom padding',
    'Detailed Description & Business Impact': 'Refined horizontal celebration card slider with 96px scroll clearance to ensure wish buttons and cards are never clipped at the bottom.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Dashboard Regression Testing',
    'Status': 'Completed',
    'Module / Layer': 'QA / Automated Verification',
    'Files Modified / Created': 'scripts/verify-sales-engineer-redesign.js',
    'Verification / Evidence': '30/30 checks passed with zero console errors',
    'Detailed Description & Business Impact': 'Executed full automated audit of Sales Engineer dashboard navigation order, role scoping, live search, and privacy invariants.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'Antigravity Developer Environment Tooling Recovery',
    'Status': 'Completed',
    'Module / Layer': 'DevOps / Tooling Infrastructure',
    'Files Modified / Created': 'Environment plugin configuration',
    'Verification / Evidence': 'PreToolUse hook error resolved; autonomous tool execution restored',
    'Detailed Description & Business Impact': 'Diagnosed and removed corrupted telemetry plugin hook path that blocked Node.js child process execution on Windows.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Employee Profile Avatar Upload – Database & Backend API',
    'Status': 'Completed',
    'Module / Layer': 'Backend / API & Storage',
    'Files Modified / Created': 'routes/hrms.js, routes/auth.js',
    'Verification / Evidence': 'POST & DELETE /api/hrms/profile/avatar verified with 5MB limit and disk cleanup',
    'Detailed Description & Business Impact': 'Added avatar_url column to users table and implemented multer disk storage in uploads/avatars/ with automatic cleanup of old files and session synchronization.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS My Profile Interactive Avatar UI & Edit Modal Photo Picker',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Self-Service Profile UI',
    'Files Modified / Created': 'public/hrms.html, public/js/hrms-app.js',
    'Verification / Evidence': 'Camera overlay, Change/Remove buttons, and modal photo preview verified',
    'Detailed Description & Business Impact': 'Built interactive profile avatar wrapper with camera badge, hover overlay, direct Change/Remove buttons, and dedicated photo selector inside the Edit Contact & Skills modal.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Multi-Component Avatar Sync (Sidebar, Profile & Birthday Celebrations)',
    'Status': 'Completed',
    'Module / Layer': 'Full-Stack / State Synchronization',
    'Files Modified / Created': 'routes/hrms.js, public/js/hrms-app.js, public/hrms.html',
    'Verification / Evidence': 'Uploaded photo reflected in My Profile, sidebar footer badge, and Celebrating Our People birthday cards',
    'Detailed Description & Business Impact': 'Enriched /api/hrms/celebrations with user_avatars lookup map and real-time DOM syncing so uploaded employee photos automatically appear inside birthday/anniversary celebration rings and View All modal.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Portal Top Viewport Gap Fix & Layout Alignment Optimization',
    'Status': 'Completed',
    'Module / Layer': 'Frontend / Layout Engine & Bug Fix',
    'Files Modified / Created': 'public/hrms.html',
    'Verification / Evidence': '0px top gap and flush sidebar alignment verified in widescreen screenshots',
    'Detailed Description & Business Impact': 'Removed stray slash before <!DOCTYPE html> that caused a top text gap and outer scrollbar, locked html/body overflow, and tightened scroll container top padding from 14px to 8px.'
  },
  {
    'Date': '10/10/2026',
    'Employee': 'Rishitha',
    'Department': 'IT',
    'Task Name': 'HRMS Profile Avatar & Celebrations End-to-End Verification',
    'Status': 'Completed',
    'Module / Layer': 'QA / Automated E2E Testing',
    'Files Modified / Created': 'scripts/verify-avatar-upload.js',
    'Verification / Evidence': 'Avatar suite: 29/29 PASS; Redesign suite: 30/30 PASS; Stage 4 suite: 34/34 PASS',
    'Detailed Description & Business Impact': 'Created and executed automated E2E test suite verifying avatar upload, rejection of invalid payloads, disk cleanup, celebration card photo rendering, and database row integrity (users: 33, leads: 151).'
  }
];

const wb = xlsx.utils.book_new();
const ws = xlsx.utils.json_to_sheet(tasks);

ws['!cols'] = [
  { wch: 12 }, // Date
  { wch: 12 }, // Employee
  { wch: 14 }, // Department
  { wch: 62 }, // Task Name
  { wch: 12 }, // Status
  { wch: 32 }, // Module / Layer
  { wch: 45 }, // Files Modified / Created
  { wch: 50 }, // Verification / Evidence
  { wch: 75 }, // Detailed Description & Business Impact
];

xlsx.utils.book_append_sheet(wb, ws, 'Tasks_Done_2026-10-10');

const docsDir = path.join(__dirname, '..', 'docs');
if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });

const outFile = path.join(docsDir, 'Technopac_CRM_Tasks_Done_2026-10-10.xlsx');
xlsx.writeFile(wb, outFile);
const csvFile = path.join(docsDir, 'Technopac_CRM_Tasks_Done_2026-10-10.csv');
xlsx.writeFile(wb, csvFile, { bookType: 'csv' });
console.log(`✅ Updated Excel & CSV task logs: ${outFile}`);
