import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { ExamPaper, ExamQuestion, ExamSection } from '../types';

export type ExportScope = 'paper' | 'answer_key' | 'both';

/**
 * Converts common LaTeX commands into clean, readable Unicode mathematical notation
 * so PDF and DOCX exports stay crisp without raw backslash noise.
 */
export function formatMathForPlainExport(text: string): string {
  if (!text) return '';
  let out = text
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$]+?)\$/g, '$1');

  const replacements: Array<[RegExp, string]> = [
    [/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)'],
    [/\\sqrt\{([^{}]+)\}/g, '√($1)'],
    [/\\int_\{?([^{}\s^]+)\}?\^\{?([^{}\s]+)\}?/g, '∫[$1→$2] '],
    [/\\int/g, '∫'],
    [/\\sum_\{?([^{}\s^]+)\}?\^\{?([^{}\s]+)\}?/g, '∑[$1→$2] '],
    [/\\sum/g, '∑'],
    [/\\prod/g, '∏'],
    [/\\infty/g, '∞'],
    [/\\pm/g, '±'],
    [/\\times/g, '×'],
    [/\\cdot/g, '·'],
    [/\\div/g, '÷'],
    [/\\leq/g, '≤'],
    [/\\geq/g, '≥'],
    [/\\neq/g, '≠'],
    [/\\approx/g, '≈'],
    [/\\equiv/g, '≡'],
    [/\\rightarrow|\\to/g, '→'],
    [/\\leftarrow/g, '←'],
    [/\\Rightarrow/g, '⇒'],
    [/\\forall/g, '∀'],
    [/\\exists/g, '∃'],
    [/\\in/g, '∈'],
    [/\\subset/g, '⊂'],
    [/\\cup/g, '∪'],
    [/\\cap/g, '∩'],
    [/\\alpha/g, 'α'],
    [/\\beta/g, 'β'],
    [/\\gamma/g, 'γ'],
    [/\\delta/g, 'δ'],
    [/\\Delta/g, 'Δ'],
    [/\\theta/g, 'θ'],
    [/\\lambda/g, 'λ'],
    [/\\mu/g, 'μ'],
    [/\\pi/g, 'π'],
    [/\\sigma/g, 'σ'],
    [/\\Sigma/g, 'Σ'],
    [/\\omega/g, 'ω'],
    [/\\Omega/g, 'Ω'],
    [/\\partial/g, '∂'],
    [/\\nabla/g, '∇'],
    [/\\degree|\^\\circ/g, '°'],
    [/\\,/g, ' '],
    [/\\left|\\right/g, ''],
    [/\\begin\{pmatrix\}|\\end\{pmatrix\}/g, ''],
    [/\\begin\{bmatrix\}|\\end\{bmatrix\}/g, ''],
    [/\\\\/g, '; '],
    [/\^2\b/g, '²'],
    [/\^3\b/g, '³'],
  ];

  for (const [pattern, rep] of replacements) {
    out = out.replace(pattern, rep);
  }
  return out.replace(/\{([^{}]+)\}/g, '$1').trim();
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9_\- ]+/g, '').trim().replace(/\s+/g, '_') || 'PaperPilot_Exam';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportPaperToPdf(paper: ExamPaper, scope: ExportScope = 'paper'): void {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 18) {
      pdf.addPage();
      y = 18;
    }
  };

  const renderExamHeader = (isAnswerKey: boolean) => {
    if (paper.institutionName) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.setTextColor(15, 23, 42);
      pdf.text(paper.institutionName.toUpperCase(), pageWidth / 2, y, { align: 'center' });
      y += 6;
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(15, 23, 42);
    const titleStr = isAnswerKey ? `${paper.title} — ANSWER KEY & SOLUTIONS` : paper.title;
    const titleLines = pdf.splitTextToSize(titleStr, contentWidth);
    pdf.text(titleLines, pageWidth / 2, y, { align: 'center' });
    y += titleLines.length * 6 + 2;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(51, 65, 85);
    const metaLine1 = [
      `Subject: ${paper.subject}`,
      paper.courseCode ? `Code: ${paper.courseCode}` : '',
      paper.classOrSemester ? `Class/Sem: ${paper.classOrSemester}` : '',
      paper.examType ? `Type: ${paper.examType}` : '',
    ]
      .filter(Boolean)
      .join('   |   ');
    pdf.text(metaLine1, pageWidth / 2, y, { align: 'center' });
    y += 5;

    const metaLine2 = [
      `Time Allowed: ${paper.durationMinutes} Minutes`,
      `Maximum Marks: ${paper.totalMarks}`,
      paper.examDate ? `Date: ${paper.examDate}` : '',
    ]
      .filter(Boolean)
      .join('   |   ');
    pdf.text(metaLine2, pageWidth / 2, y, { align: 'center' });
    y += 6;

    if (!isAnswerKey) {
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.3);
      pdf.rect(margin, y, contentWidth, 11);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.text('Student Name: ___________________________________', margin + 3, y + 7);
      pdf.text('Roll No.: _____________________', margin + contentWidth * 0.62, y + 7);
      y += 15;

      if (paper.instructions.length > 0) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(15, 23, 42);
        pdf.text('GENERAL INSTRUCTIONS:', margin, y);
        y += 5;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(51, 65, 85);
        for (const instr of paper.instructions) {
          const lines = pdf.splitTextToSize(`• ${formatMathForPlainExport(instr)}`, contentWidth - 4);
          ensureSpace(lines.length * 4.2 + 2);
          pdf.text(lines, margin + 2, y);
          y += lines.length * 4.2 + 1;
        }
        y += 3;
      }
    }

    pdf.setDrawColor(30, 58, 138);
    pdf.setLineWidth(0.5);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 7;
  };

  const renderSectionQuestions = (section: ExamSection, isAnswerKey: boolean) => {
    ensureSpace(16);
    pdf.setFillColor(241, 245, 249);
    pdf.rect(margin, y - 4.5, contentWidth, 8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(section.title, margin + 2.5, y + 0.5);
    pdf.text(`[${section.totalMarks} Marks]`, pageWidth - margin - 2.5, y + 0.5, { align: 'right' });
    y += 7;

    if (!isAnswerKey && section.instructions) {
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(9);
      pdf.setTextColor(71, 85, 105);
      const instrLines = pdf.splitTextToSize(formatMathForPlainExport(section.instructions), contentWidth);
      pdf.text(instrLines, margin, y);
      y += instrLines.length * 4 + 3;
    }

    for (const q of section.questions) {
      renderQuestion(q, isAnswerKey);
    }
    y += 3;
  };

  const renderQuestion = (q: ExamQuestion, isAnswerKey: boolean) => {
    const qText = formatMathForPlainExport(q.questionText);
    const qLines = pdf.splitTextToSize(`Q${q.number}. ${qText}`, contentWidth - 24);
    ensureSpace(qLines.length * 4.8 + 10);

    pdf.setFont('helvetica', isAnswerKey ? 'bold' : 'normal');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text(qLines, margin, y);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(51, 65, 85);
    pdf.text(`(${q.marks} ${q.marks === 1 ? 'Mark' : 'Marks'})`, pageWidth - margin, y, { align: 'right' });
    y += qLines.length * 4.8 + 2;

    if (!isAnswerKey) {
      if (q.codeSnippet) {
        const codeLines = q.codeSnippet.split('\n');
        const boxHeight = codeLines.length * 4.2 + 5;
        ensureSpace(boxHeight + 4);
        pdf.setFillColor(248, 250, 252);
        pdf.setDrawColor(203, 213, 225);
        pdf.rect(margin + 4, y - 2, contentWidth - 6, boxHeight, 'FD');
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        let codeY = y + 2;
        for (const cl of codeLines) {
          const wrapped = pdf.splitTextToSize(cl || ' ', contentWidth - 12);
          pdf.text(wrapped, margin + 6.5, codeY);
          codeY += wrapped.length * 4.2;
        }
        y += boxHeight + 3;
      }

      if (q.options && q.options.length > 0) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        pdf.setTextColor(30, 41, 59);
        for (const opt of q.options) {
          const optLines = pdf.splitTextToSize(formatMathForPlainExport(opt), contentWidth - 10);
          ensureSpace(optLines.length * 4.3 + 1.5);
          pdf.text(optLines, margin + 6, y);
          y += optLines.length * 4.3 + 1.2;
        }
      }
      y += 3;
    } else {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(30, 58, 138);
      const ansLines = pdf.splitTextToSize(`Answer: ${formatMathForPlainExport(q.correctAnswer)}`, contentWidth - 8);
      ensureSpace(ansLines.length * 4.5 + 3);
      pdf.text(ansLines, margin + 4, y);
      y += ansLines.length * 4.5 + 2;

      if (q.solutionSteps) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(51, 65, 85);
        const stepLines = pdf.splitTextToSize(
          `Solution Steps: ${formatMathForPlainExport(q.solutionSteps)}`,
          contentWidth - 8
        );
        ensureSpace(stepLines.length * 4.2 + 3);
        pdf.text(stepLines, margin + 4, y);
        y += stepLines.length * 4.2 + 2;
      }

      if (q.solutionCode) {
        const codeLines = q.solutionCode.split('\n');
        const boxHeight = codeLines.length * 4.2 + 5;
        ensureSpace(boxHeight + 4);
        pdf.setFillColor(248, 250, 252);
        pdf.setDrawColor(203, 213, 225);
        pdf.rect(margin + 4, y - 2, contentWidth - 6, boxHeight, 'FD');
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        let codeY = y + 2;
        for (const cl of codeLines) {
          pdf.text(cl.slice(0, 95), margin + 6.5, codeY);
          codeY += 4.2;
        }
        y += boxHeight + 3;
      }
      y += 2;
    }
  };

  if (scope === 'paper' || scope === 'both') {
    renderExamHeader(false);
    for (const sec of paper.sections) {
      renderSectionQuestions(sec, false);
    }
  }

  if (scope === 'answer_key' || scope === 'both') {
    if (scope === 'both') {
      pdf.addPage();
      y = 18;
    }
    renderExamHeader(true);
    for (const sec of paper.sections) {
      renderSectionQuestions(sec, true);
    }
  }

  // Page numbers
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `${paper.subject} — ${paper.title}`,
      margin,
      pageHeight - 9
    );
    pdf.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 9, {
      align: 'right',
    });
  }

  const suffix = scope === 'answer_key' ? '_Answer_Key' : scope === 'both' ? '_Paper_and_Key' : '';
  pdf.save(`${sanitizeFilename(paper.title)}${suffix}.pdf`);
}

export async function exportPaperToDocx(paper: ExamPaper, scope: ExportScope = 'paper'): Promise<void> {
  const children: Array<Paragraph | Table> = [];

  const buildHeaderBlock = (isAnswerKey: boolean) => {
    if (paper.institutionName) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: paper.institutionName.toUpperCase(),
              bold: true,
              size: 26,
              color: '0F172A',
            }),
          ],
        })
      );
    }

    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: isAnswerKey ? `${paper.title} — ANSWER KEY & SOLUTIONS` : paper.title,
            bold: true,
            size: 30,
            color: '0F172A',
          }),
        ],
      })
    );

    const metaTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: 'Subject: ', bold: true, size: 20 }),
                    new TextRun({ text: paper.subject, size: 20 }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({ text: 'Maximum Marks: ', bold: true, size: 20 }),
                    new TextRun({ text: String(paper.totalMarks), size: 20 }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: 'Class / Semester: ', bold: true, size: 20 }),
                    new TextRun({ text: paper.classOrSemester || paper.academicLevel, size: 20 }),
                    paper.courseCode ? new TextRun({ text: ` (${paper.courseCode})`, size: 20 }) : new TextRun(''),
                  ],
                }),
              ],
            }),
            new TableCell({
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({ text: 'Time Allowed: ', bold: true, size: 20 }),
                    new TextRun({ text: `${paper.durationMinutes} Minutes`, size: 20 }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
    children.push(metaTable);

    if (!isAnswerKey) {
      children.push(
        new Paragraph({
          spacing: { before: 180, after: 160 },
          border: {
            top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          },
          children: [
            new TextRun({
              text: '  Student Name: ______________________________     Roll Number: __________________  ',
              size: 20,
            }),
          ],
        })
      );

      if (paper.instructions.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 60 },
            children: [new TextRun({ text: 'GENERAL INSTRUCTIONS:', bold: true, size: 20 })],
          })
        );
        for (const instr of paper.instructions) {
          children.push(
            new Paragraph({
              spacing: { after: 40 },
              indent: { left: 260 },
              children: [new TextRun({ text: `• ${formatMathForPlainExport(instr)}`, size: 19 })],
            })
          );
        }
      }
    }

    children.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
  };

  const buildSections = (isAnswerKey: boolean) => {
    for (const section of paper.sections) {
      children.push(
        new Paragraph({
          spacing: { before: 220, after: 80 },
          shading: { type: ShadingType.CLEAR, fill: 'EEF2FF' },
          children: [
            new TextRun({
              text: `${section.title}   [${section.totalMarks} Marks]`,
              bold: true,
              size: 22,
              color: '1E3A8A',
            }),
          ],
        })
      );

      if (!isAnswerKey && section.instructions) {
        children.push(
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: formatMathForPlainExport(section.instructions),
                italics: true,
                size: 19,
                color: '475569',
              }),
            ],
          })
        );
      }

      for (const q of section.questions) {
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 60 },
            children: [
              new TextRun({
                text: `Q${q.number}. `,
                bold: true,
                size: 21,
              }),
              new TextRun({
                text: `${formatMathForPlainExport(q.questionText)}  `,
                size: 21,
              }),
              new TextRun({
                text: `(${q.marks} ${q.marks === 1 ? 'Mark' : 'Marks'})`,
                bold: true,
                size: 19,
                color: '334155',
              }),
            ],
          })
        );

        if (!isAnswerKey) {
          if (q.codeSnippet) {
            for (const line of q.codeSnippet.split('\n')) {
              children.push(
                new Paragraph({
                  indent: { left: 360 },
                  shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                  spacing: { after: 20 },
                  children: [
                    new TextRun({
                      text: line || ' ',
                      font: 'Consolas',
                      size: 18,
                      color: '0F172A',
                    }),
                  ],
                })
              );
            }
          }

          if (q.options && q.options.length > 0) {
            for (const opt of q.options) {
              children.push(
                new Paragraph({
                  indent: { left: 360 },
                  spacing: { after: 40 },
                  children: [new TextRun({ text: formatMathForPlainExport(opt), size: 20 })],
                })
              );
            }
          }
        } else {
          children.push(
            new Paragraph({
              indent: { left: 320 },
              spacing: { after: 60 },
              children: [
                new TextRun({ text: 'Answer: ', bold: true, size: 20, color: '1E3A8A' }),
                new TextRun({ text: formatMathForPlainExport(q.correctAnswer), size: 20 }),
              ],
            })
          );

          if (q.solutionSteps) {
            children.push(
              new Paragraph({
                indent: { left: 320 },
                spacing: { after: 60 },
                children: [
                  new TextRun({ text: 'Solution Steps: ', bold: true, size: 19, color: '475569' }),
                  new TextRun({ text: formatMathForPlainExport(q.solutionSteps), size: 19 }),
                ],
              })
            );
          }

          if (q.solutionCode) {
            for (const line of q.solutionCode.split('\n')) {
              children.push(
                new Paragraph({
                  indent: { left: 360 },
                  shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                  spacing: { after: 20 },
                  children: [
                    new TextRun({
                      text: line || ' ',
                      font: 'Consolas',
                      size: 18,
                    }),
                  ],
                })
              );
            }
          }
        }
      }
    }
  };

  if (scope === 'paper' || scope === 'both') {
    buildHeaderBlock(false);
    buildSections(false);
  }

  if (scope === 'answer_key' || scope === 'both') {
    if (scope === 'both') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    buildHeaderBlock(true);
    buildSections(true);
  }

  const docxDoc = new Document({
    sections: [
      {
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `${paper.subject}  |  Page `, size: 17, color: '64748B' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 17, color: '64748B' }),
                  new TextRun({ text: ' of ', size: 17, color: '64748B' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 17, color: '64748B' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(docxDoc);
  const suffix = scope === 'answer_key' ? '_Answer_Key' : scope === 'both' ? '_Paper_and_Key' : '';
  triggerBlobDownload(blob, `${sanitizeFilename(paper.title)}${suffix}.docx`);
}
