const PDFDocument = require('pdfkit');
const { query, queryOne } = require('../config/database');

async function getResumeWithSections(uuid) {
  const resume = await queryOne(
    `SELECT r.*, t.name as template_name, t.slug as template_slug, t.config as template_config
     FROM resumes r LEFT JOIN templates t ON r.template_id = t.id WHERE r.uuid = ?`,
    [uuid]
  );
  if (!resume) return null;
  const sections = await query(
    'SELECT * FROM resume_sections WHERE resume_id = ? AND is_visible = 1 ORDER BY sort_order ASC',
    [resume.id]
  );
  resume.sections = sections.map(s => ({
    ...s,
    content: typeof s.content === 'string' ? JSON.parse(s.content) : s.content,
  }));
  if (resume.customization && typeof resume.customization === 'string')
    resume.customization = JSON.parse(resume.customization);
  if (resume.template_config && typeof resume.template_config === 'string')
    resume.template_config = JSON.parse(resume.template_config);
  return resume;
}

function getSectionTitle(section) {
  if (section.custom_title) return section.custom_title;
  const titles = {
    personal_info: 'Personal Information', summary: 'Professional Summary',
    objective: 'Career Objective', education: 'Education', experience: 'Work Experience',
    skills: 'Skills', projects: 'Projects', certifications: 'Certifications',
    achievements: 'Achievements', languages: 'Languages', interests: 'Interests',
    declaration: 'Declaration', publications: 'Publications', volunteer: 'Volunteer Work',
    awards: 'Awards & Recognition', references: 'References',
  };
  return titles[section.section_type] || 'Section';
}

// POST /api/downloads/pdf/:id
const downloadPDF = async (req, res, next) => {
  try {
    const { id } = req.params;
    const resume = await getResumeWithSections(id);
    if (!resume) return res.status(404).json({ success: false, message: 'Resume not found' });

    const customization = resume.customization || {};
    const primaryColor = customization.primaryColor || '#1a1a2e';
    const accentColor = customization.accentColor || '#e94560';

    const doc = new PDFDocument({
      size: 'A4', margins: { top: 40, bottom: 40, left: 50, right: 50 }, bufferPages: true,
    });

    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));

    const personalSection = resume.sections.find(s => s.section_type === 'personal_info');
    const personal = personalSection?.content || {};
    const name = personal.name || resume.title || 'Resume';

    // ── Header ─────────────────────────────────────────────
    doc.rect(0, 0, doc.page.width, 90).fill(primaryColor);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(24).text(name, 50, 22, { align: 'left' });

    const contactItems = [
      personal.email, personal.phone, personal.location,
      personal.linkedin, personal.website,
    ].filter(Boolean);

    doc.font('Helvetica').fontSize(9).fillColor('#e0e0e0')
      .text(contactItems.join('  |  '), 50, 55, { align: 'left', width: doc.page.width - 100 });

    doc.rect(0, 90, doc.page.width, 4).fill(accentColor);

    let y = 110;

    for (const section of resume.sections) {
      if (section.section_type === 'personal_info') continue;
      const content = section.content;
      const title = getSectionTitle(section);

      if (y > doc.page.height - 80) { doc.addPage(); y = 40; }

      // Section header
      doc.font('Helvetica-Bold').fontSize(11).fillColor(primaryColor).text(title.toUpperCase(), 50, y);
      y += 16;
      doc.moveTo(50, y).lineTo(doc.page.width - 50, y).lineWidth(1.5).strokeColor(accentColor).stroke();
      y += 8;

      // Section content
      if (section.section_type === 'summary' || section.section_type === 'objective') {
        if (content.text) {
          doc.font('Helvetica').fontSize(10).fillColor('#333333')
            .text(content.text, 50, y, { width: doc.page.width - 100, align: 'justify' });
          y += doc.heightOfString(content.text, { width: doc.page.width - 100 }) + 12;
        }
      }

      if (section.section_type === 'experience' && content.items) {
        for (const item of content.items) {
          if (y > doc.page.height - 100) { doc.addPage(); y = 40; }
          doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1a1a1a').text(item.jobTitle || '', 50, y);
          const dateStr = `${item.startDate || ''} – ${item.endDate || 'Present'}`;
          doc.font('Helvetica').fontSize(9).fillColor('#666666')
            .text(dateStr, 50, y, { align: 'right', width: doc.page.width - 100 });
          y += 14;
          doc.font('Helvetica').fontSize(9.5).fillColor(accentColor)
            .text(`${item.company || ''}${item.location ? '  ·  ' + item.location : ''}`, 50, y);
          y += 14;
          const bullets = item.bullets || (item.description ? [item.description] : []);
          for (const bullet of bullets) {
            if (y > doc.page.height - 60) { doc.addPage(); y = 40; }
            doc.font('Helvetica').fontSize(9.5).fillColor('#333333')
              .text(`• ${bullet}`, 55, y, { width: doc.page.width - 110 });
            y += doc.heightOfString(bullet, { width: doc.page.width - 115 }) + 5;
          }
          y += 8;
        }
      }

      if (section.section_type === 'education' && content.items) {
        for (const item of content.items) {
          if (y > doc.page.height - 80) { doc.addPage(); y = 40; }
          doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1a1a1a').text(item.degree || '', 50, y);
          doc.font('Helvetica').fontSize(9).fillColor('#666666')
            .text(`${item.startYear || ''} – ${item.endYear || ''}`, 50, y, { align: 'right', width: doc.page.width - 100 });
          y += 14;
          doc.font('Helvetica').fontSize(9.5).fillColor(accentColor).text(item.institution || '', 50, y);
          if (item.gpa) {
            doc.font('Helvetica').fontSize(9).fillColor('#666').text(`GPA: ${item.gpa}`, 200, y);
          }
          y += 20;
        }
      }

      if (section.section_type === 'skills' && content.categories) {
        for (const cat of content.categories) {
          if (y > doc.page.height - 60) { doc.addPage(); y = 40; }
          if (cat.name && content.categories.length > 1) {
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#333').text(`${cat.name}:`, 50, y);
            y += 14;
          }
          const skillText = (cat.skills || []).join('  ·  ');
          doc.font('Helvetica').fontSize(9.5).fillColor('#333333').text(skillText, 55, y, { width: doc.page.width - 110 });
          y += doc.heightOfString(skillText, { width: doc.page.width - 110 }) + 8;
        }
      }

      if (section.section_type === 'projects' && content.items) {
        for (const item of content.items) {
          if (y > doc.page.height - 80) { doc.addPage(); y = 40; }
          doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1a1a1a').text(item.name || '', 50, y);
          if (item.technologies) {
            const techStr = Array.isArray(item.technologies) ? item.technologies.join(', ') : item.technologies;
            doc.font('Helvetica').fontSize(8.5).fillColor(accentColor).text(techStr, 50, y, { align: 'right', width: doc.page.width - 100 });
          }
          y += 14;
          if (item.description) {
            doc.font('Helvetica').fontSize(9.5).fillColor('#333333').text(item.description, 55, y, { width: doc.page.width - 110 });
            y += doc.heightOfString(item.description, { width: doc.page.width - 110 }) + 8;
          }
        }
      }

      if (section.section_type === 'certifications' && content.items) {
        for (const item of content.items) {
          if (y > doc.page.height - 60) { doc.addPage(); y = 40; }
          doc.font('Helvetica-Bold').fontSize(10).fillColor('#1a1a1a').text(item.name || '', 50, y);
          doc.font('Helvetica').fontSize(9).fillColor('#666').text(item.date || '', 50, y, { align: 'right', width: doc.page.width - 100 });
          y += 13;
          doc.font('Helvetica').fontSize(9.5).fillColor('#666666').text(item.issuer || '', 55, y);
          y += 16;
        }
      }

      if ((section.section_type === 'languages' || section.section_type === 'interests') && content.items) {
        const items = content.items.map(i => typeof i === 'string' ? i : `${i.name || ''}${i.level ? ' ('+i.level+')' : ''}`);
        doc.font('Helvetica').fontSize(9.5).fillColor('#333').text(items.join('  ·  '), 50, y, { width: doc.page.width - 100 });
        y += 20;
      }

      y += 6;
    }

    // Footer
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.font('Helvetica').fontSize(8).fillColor('#aaaaaa')
        .text(`Page ${i + 1} of ${range.count}`, 0, doc.page.height - 25, { align: 'center' });
    }

    doc.end();

    await new Promise(resolve => doc.on('end', resolve));
    const pdfBuffer = Buffer.concat(chunks);

    // Log download
    await query(
      'INSERT INTO downloads (resume_id, user_id, format, ip_address, file_size_bytes) VALUES (?, ?, "pdf", ?, ?)',
      [resume.id, req.user?.role !== 'guest' ? req.user?.id : null, req.ip, pdfBuffer.length]
    );
    await query('UPDATE resumes SET download_count = download_count + 1 WHERE id = ?', [resume.id]);

    const filename = `${(name || 'resume').replace(/[^a-z0-9]/gi, '_').toLowerCase()}_resume.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.end(pdfBuffer);
  } catch (error) { next(error); }
};

// POST /api/downloads/docx/:id
const downloadDOCX = async (req, res, next) => {
  try {
    const { id } = req.params;
    const resume = await getResumeWithSections(id);
    if (!resume) return res.status(404).json({ success: false, message: 'Resume not found' });

    const personal = resume.sections.find(s => s.section_type === 'personal_info')?.content || {};
    const name = personal.name || resume.title || 'Resume';
    const customization = resume.customization || {};
    const primaryColor = (customization.primaryColor || '#1a1a2e').replace('#', '');
    const accentColor = (customization.accentColor || '#e94560').replace('#', '');

    // Build DOCX XML manually
    const xmlHeader = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>`;

    let bodyXml = '';

    // Name heading
    bodyXml += `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="${primaryColor}"/></w:rPr>
      <w:t>${escapeXml(name)}</w:t></w:r></w:p>`;

    // Contact line
    const contacts = [personal.email, personal.phone, personal.location, personal.linkedin].filter(Boolean);
    if (contacts.length) {
      bodyXml += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>
        <w:r><w:rPr><w:sz w:val="18"/><w:color w:val="666666"/></w:rPr>
        <w:t>${escapeXml(contacts.join(' | '))}</w:t></w:r></w:p>`;
    }

    bodyXml += `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:color="${accentColor}"/></w:pBdr></w:pPr></w:p>`;

    for (const section of resume.sections) {
      if (section.section_type === 'personal_info') continue;
      const content = section.content;
      const title = getSectionTitle(section);

      // Section heading
      bodyXml += `<w:p><w:pPr><w:spacing w:before="200" w:after="60"/></w:pPr>
        <w:r><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="${primaryColor}"/><w:caps/></w:rPr>
        <w:t>${escapeXml(title)}</w:t></w:r></w:p>`;

      if ((section.section_type === 'summary' || section.section_type === 'objective') && content.text) {
        bodyXml += `<w:p><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>${escapeXml(content.text)}</w:t></w:r></w:p>`;
      }

      if (section.section_type === 'experience' && content.items) {
        for (const item of content.items) {
          bodyXml += `<w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${escapeXml(item.jobTitle || '')}</w:t></w:r>
            <w:r><w:rPr><w:sz w:val="18"/><w:color w:val="666666"/></w:rPr>
            <w:t xml:space="preserve">  —  ${escapeXml(item.company || '')}${item.location ? ' · '+item.location : ''}</w:t></w:r></w:p>`;
          const bullets = item.bullets || (item.description ? [item.description] : []);
          for (const b of bullets) {
            bodyXml += `<w:p><w:pPr><w:ind w:left="360"/><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>
              <w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>• ${escapeXml(b)}</w:t></w:r></w:p>`;
          }
        }
      }

      if (section.section_type === 'education' && content.items) {
        for (const item of content.items) {
          bodyXml += `<w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${escapeXml(item.degree || '')}</w:t></w:r>
            <w:r><w:rPr><w:sz w:val="20"/><w:color w:val="${accentColor}"/></w:rPr>
            <w:t xml:space="preserve">  |  ${escapeXml(item.institution || '')} (${item.startYear || ''}–${item.endYear || ''})</w:t></w:r></w:p>`;
        }
      }

      if (section.section_type === 'skills' && content.categories) {
        for (const cat of content.categories) {
          const skillLine = (cat.skills || []).join(' · ');
          bodyXml += `<w:p><w:r><w:rPr><w:b/><w:sz w:val="20"/></w:rPr><w:t>${escapeXml(cat.name || 'Skills')}: </w:t></w:r>
            <w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>${escapeXml(skillLine)}</w:t></w:r></w:p>`;
        }
      }

      if (section.section_type === 'projects' && content.items) {
        for (const item of content.items) {
          const tech = Array.isArray(item.technologies) ? item.technologies.join(', ') : (item.technologies || '');
          bodyXml += `<w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${escapeXml(item.name || '')}</w:t></w:r>
            ${tech ? `<w:r><w:rPr><w:sz w:val="18"/><w:color w:val="${accentColor}"/></w:rPr><w:t xml:space="preserve">  [${escapeXml(tech)}]</w:t></w:r>` : ''}</w:p>`;
          if (item.description) {
            bodyXml += `<w:p><w:pPr><w:ind w:left="360"/></w:pPr><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>${escapeXml(item.description)}</w:t></w:r></w:p>`;
          }
        }
      }
    }

    const xmlFooter = `<w:sectPr>
      <w:pgMar w:top="720" w:right="900" w:bottom="720" w:left="900"/>
    </w:sectPr></w:body></w:document>`;

    const fullXml = xmlHeader + bodyXml + xmlFooter;

    await query(
      'INSERT INTO downloads (resume_id, user_id, format, ip_address) VALUES (?, ?, "docx", ?)',
      [resume.id, req.user?.role !== 'guest' ? req.user?.id : null, req.ip]
    );

    const filename = `${(name || 'resume').replace(/[^a-z0-9]/gi, '_').toLowerCase()}_resume.docx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(fullXml, 'utf8'));
  } catch (error) { next(error); }
};

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

module.exports = { downloadPDF, downloadDOCX };
