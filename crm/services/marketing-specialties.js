'use strict';

// The Digital Marketing image lists specialist titles. Keep those titles in the
// existing designation field and route work by specialty without adding CRM tiers.
const PROFILES = [
  { key: 'seo', label: 'SEO Executive' },
  { key: 'ads', label: 'Ads Executive' },
  { key: 'designer', label: 'Designer' },
  { key: 'video', label: 'Video Editor' },
  { key: 'website', label: 'Website Admin' },
];

function profile(user) {
  const designation = String(user?.designation || '').trim().toLowerCase();
  if (/\bseo\b|search engine optimisation|search engine optimization/.test(designation)) return PROFILES[0];
  if (/\bads? executive\b|paid media/.test(designation)) return PROFILES[1];
  if (/\bdesigner\b|graphic design/.test(designation)) return PROFILES[2];
  if (/video editor|\bvideo producer\b/.test(designation)) return PROFILES[3];
  if (/website admin|web admin|web administrator/.test(designation)) return PROFILES[4];
  return null;
}

function canTakeWork(user, channel, workType = '') {
  const p = profile(user);
  if (!p) return true; // Existing generic Marketing Executive accounts remain unchanged.
  const c = String(channel || '').trim().toLowerCase();
  const t = String(workType || '').trim().toLowerCase();
  if (p.key === 'seo') return ['seo & organic', 'seo', 'website', 'website maintenance & cro'].includes(c);
  if (p.key === 'ads') return ['meta ads', 'google ads'].includes(c);
  if (p.key === 'designer') return ['content', 'creative', 'other'].includes(t);
  if (p.key === 'video') return ['youtube', 'meta & social profiles', 'social media'].includes(c) && ['content', 'other'].includes(t);
  if (p.key === 'website') return ['website', 'website maintenance & cro'].includes(c);
  return true;
}

function contentWorkType(type) {
  const t = String(type || '').trim().toLowerCase();
  if (['post','story','email','blog','video'].includes(t)) return 'content';
  if (['creative','ad'].includes(t)) return 'creative';
  // 5 Dec 2026 (Claude): the image's content / creative production types (routes/marketing.js CONTENT_TYPES).
  if (['content_brief','product_spec','landing_copy','reel','youtube_video','short','product_demo','process_video','testimonial','caption','script','storyboard','subtitles_vo','language_version'].includes(t)) return 'content';
  if (['banner','brochure','design_template'].includes(t)) return 'creative';
  return t;
}

function isSpecialist(user) { return user?.tier === 'sub_marketer' && !!profile(user); }

function assertCanTakeWork(user, channel, workType = '') {
  if (canTakeWork(user, channel, workType)) return;
  const p = profile(user);
  const channelText = String(channel || 'this channel');
  const taskText = workType ? ` (${workType})` : '';
  const error = new Error(`${p.label} cannot be assigned ${channelText}${taskText}. Choose a channel and task type for that specialty.`);
  error.status = 400;
  throw error;
}

module.exports = { PROFILES, profile, canTakeWork, contentWorkType, isSpecialist, assertCanTakeWork };
