import React from 'react';
import './ResumePreview.css';
import ResumePreviewRouter from './ResumePreviewRouter';

export default function ResumePreview({ sections = [], customization = {}, templateSlug = 'executive-pro', scale = 1 }) {
  return (
    <ResumePreviewRouter 
      sections={sections} 
      customization={customization}
      templateSlug={templateSlug}
    />
  );
}
