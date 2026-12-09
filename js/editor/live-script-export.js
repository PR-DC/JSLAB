/**
 * @file JSLAB Editor live script export
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EDITOR_LIVE_FIGURE } = require('./live-figure');

/**
 * Exports full live document snapshots with text and figure images.
 */
class PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT {
  /**
   * Collects the document and writes it to the selected file.
   * @param {Object} live Live script controller.
   * @param {string} format pdf, html or tex.
   * @param {Object} [target] Destination selected by Save As.
   * @returns {Promise<boolean>} Whether the export was written.
   */
  static async save(live, format, target) {
    const { script } = live;
    const platform = script.win.platform;
    const title = script.name.replace(/\.ljsl$/i, '');
    const label = language.currentString({ pdf: 811, html: 812, tex: 813 }[format]);
    target ??= await platform.chooseSaveTarget({
      title: label,
      defaultPath: title + '.' + format,
      buttonLabel: language.currentString(145),
      filters: [{ name: label, extensions: [format] }]
    });
    if(!target || !script.tab.isConnected) return false;
    if(target.path && !target.path.toLowerCase().endsWith('.' + format)) target.path += '.' + format;

    const sections = live.sections(script.code_editor.getValue()).map(section => ({
      title: section.title, blocks: live.contentBlocks(section.code),
      output: live.outputs.get(section.key) || [], results: []
    }));
    for(const section of sections) {
      for(const output of this._orderedResults(section.output)) {
        if(output?.type === 'figure' && Array.isArray(output.figure?.data)) {
          section.results.push(await this.figureImage(platform, output.figure, format === 'tex' ? 'jpeg' : 'png'));
        } else if(output?.type === 'control' && typeof output.control?.label === 'string') {
          const { label, value, type } = output.control;
          const text = type === 'button' ? label : type === 'label' ? value : label + ' — ' + String(value);
          section.results.push({ text });
        } else if(output?.type === 'layout' && typeof output.layout?.title === 'string' && output.layout.title) {
          section.results.push({ text: output.layout.title });
        } else if(typeof output?.text === 'string') {
          section.results.push({ text: output.text, error: output.type === 'error' });
        }
      }
    }
    const data = format === 'pdf' ? await this.pdf(platform, title, sections) : this[format](title, sections);
    const mime = { pdf: 'application/pdf', html: 'text/html;charset=utf-8', tex: 'application/x-tex' };
    return await platform.writeSaveTarget(target, data, mime[format]) !== false;
  }

  /** Visits a panel or tab's results immediately after its heading. */
  static _orderedResults(outputs) {
    const roots = [];
    const children = new Map();
    for(const output of outputs) {
      const parent = (output?.control || output?.layout)?.parent;
      if(parent === undefined) {
        roots.push(output);
      } else {
        if(!children.has(parent)) children.set(parent, []);
        children.get(parent).push(output);
      }
    }
    const ordered = [];
    const collect = output => {
      ordered.push(output);
      if(output?.type !== 'layout') return;
      const id = output.layout?.id;
      const nested = children.get(id);
      if(nested) {
        children.delete(id);
        nested.forEach(collect);
      }
    };
    roots.forEach(collect);
    return ordered;
  }

  /**
   * Captures a static image using the same Figure viewer as the Editor.
   * @param {Object} platform Editor host services.
   * @param {Object} figure Saved figure data.
   * @param {string} format Output image format.
   * @returns {Promise<Object>} Image and dimensions.
   */
  static async figureImage(platform, figure, format) {
    const plot = new PRDC_JSLAB_EDITOR_LIVE_FIGURE(platform, figure, undefined, true);
    document.body.append(plot.element);
    try {
      const viewer = await plot.ready;
      const width = viewer.plot_cont.clientWidth;
      const height = viewer.plot_cont.clientHeight;
      const image = await viewer.toImage(format, [width, height]);
      return { image, width, height };
    } finally {
      plot.close();
    }
  }

  /**
   * Writes searchable text and paginated figure images to a PDF.
   * @returns {Promise<Uint8Array>} PDF bytes.
   */
  static async pdf(platform, title, sections) {
    const { PDFDocument, fonts: [font, mono] } = await platform.loadLivePdf([
      'roboto-v20-latin-ext_latin_greek-ext_greek_cyrillic-ext_cyrillic-regular.ttf',
      'RobotoMono-VariableFont_wght.ttf'
    ]);
    const doc = new PDFDocument({ size: 'A4', margin: 46, info: { Title: title } });
    const data = [];
    const done = new Promise((resolve, reject) => {
      doc.on('data', chunk => data.push(chunk));
      doc.on('end', () => {
        const bytes = new Uint8Array(data.reduce((size, chunk) => size + chunk.length, 0));
        let offset = 0;
        for(const chunk of data) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        resolve(bytes);
      });
      doc.on('error', reject);
    });
    try {
      doc.registerFont('Text', font);
      doc.registerFont('Code', mono);
      doc.font('Text').fontSize(22).fillColor('#172e44').text(title).moveDown();
      for(const section of sections) {
        if(section.title) doc.font('Text').fontSize(15).fillColor('#172e44').text(section.title).moveDown(0.4);
        for(const block of section.blocks) {
          const isCode = block.type === 'code';
          doc.font(isCode ? 'Code' : 'Text').fontSize(isCode ? 9 : 11).fillColor('#212b31')
            .text(block.text).moveDown(0.5);
        }
        for(const result of section.results) {
          if(result.image) {
            const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
            const height = width * result.height / result.width;
            if(doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
            doc.image(result.image, doc.x, doc.y, { width });
            doc.y += height + 12;
          } else {
            doc.font('Code').fontSize(9).fillColor(result.error ? '#b62938' : '#285259')
              .text(result.text).moveDown(0.5);
          }
        }
        doc.moveDown(0.8);
      }
      doc.end();
      return await done;
    } finally {
      doc.destroy();
    }
  }

  /**
   * Builds a standalone HTML document using only escaped text and embedded images.
   * @returns {string} HTML document.
   */
  static html(title, sections) {
    const escape = value => String(value).replace(/[&<>"']/g, char =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    const text = sections.map(section => {
      const heading = section.title ? '<h2>' + escape(section.title) + '</h2>' : '';
      const blocks = section.blocks.map(block => block.type === 'code' ?
        '<pre class="code">' + escape(block.text) + '</pre>' : '<p>' + escape(block.text) + '</p>').join('');
      const results = section.results.map(result => result.image ? '<img src="' + escape(result.image) + '" alt="">' :
        '<pre class="' + (result.error ? 'error' : 'output') + '">' + escape(result.text) + '</pre>').join('');
      return '<section>' + heading + blocks + results + '</section>';
    }).join('\n');
    return '<!DOCTYPE html><meta charset="utf-8"><title>' + escape(title) + '</title>' +
      '<style>body{font:16px system-ui;color:#212b31;margin:40px auto;padding:0 24px;max-width:880px}' +
      'section{margin-block:28px}h1,h2{color:#172e44}img{display:block;max-width:100%;height:auto}' +
      'p,pre{white-space:pre-wrap;overflow-wrap:anywhere}pre{padding:10px 14px}' +
      '.code{background:#f0f3f5}.output,.error{border-left:3px solid #087e8b}.error{color:#b62938}</style>' +
      '<h1>' + escape(title) + '</h1>' + text;
  }

  /**
   * Builds a self-contained pdfLaTeX document with embedded figure images.
   * @returns {string} LaTeX source.
   */
  static tex(title, sections) {
    const escape = value => String(value).replace(/[\\{}%$&#_^~<>]/g, char =>
      ({ '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '%': '\\%', '$': '\\$', '&': '\\&',
        '#': '\\#', '_': '\\_', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}',
        '<': '\\textless{}', '>': '\\textgreater{}' })[char]);
    const code = text => ['\\begin{quote}\\ttfamily\\raggedright',
      ...text.split('\n').map(line => '\\noindent ' + escape(line).replace(/ /g, '\\ ') + '\\strut\\par'),
      '\\end{quote}'].join('\n');
    const figure = ({ image, width, height }) => {
      const bytes = atob(image.split(',')[1]);
      const hex = Array.from(bytes, char => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
      return '\\jslabfigure{' + width + '}{' + height + '}{%\n' + hex.match(/.{1,96}/g).join('\n') + '\n}';
    };
    const body = sections.flatMap(section => [
      section.title ? '\\section*{' + escape(section.title) + '}' : '',
      ...section.blocks.map(block => block.type === 'code' ? code(block.text) : escape(block.text) + '\n'),
      ...section.results.map(result => result.image ? figure(result) : code(result.text))
    ]);
    return [String.raw`% Compile with pdfLaTeX. Figure images are embedded in this file.
\documentclass{article}
\usepackage[T1]{fontenc}
\makeatletter
\newdimen\jslabfigureheight
\newcommand{\jslabfigure}[3]{%
  \par\begingroup
  \jslabfigureheight=\dimexpr\linewidth/#1*#2\relax
  \edef\jslabwidth{\strip@pt\dimexpr\linewidth*7200/7227\relax}%
  \edef\jslabheight{\strip@pt\dimexpr\jslabfigureheight*7200/7227\relax}%
  \pdfcompresslevel=0
  \immediate\pdfobj stream attr {%
    /Type /XObject /Subtype /Image /Width #1 /Height #2
    /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode]
  }{#3>}%
  \edef\jslabimage{\the\pdflastobj\space 0 R}%
  \setbox0=\hbox to\linewidth{\vrule width0pt height\jslabfigureheight
    \pdfliteral{q \jslabwidth\space 0 0 \jslabheight\space 0 0 cm /JSF Do Q}\hss}%
  \immediate\pdfxform resources {/XObject << /JSF \jslabimage >>} 0
  \noindent\pdfrefxform\pdflastxform\par\endgroup
}
\makeatother
\begin{document}`, '\\section*{' + escape(title) + '}', ...body, '\\end{document}', ''].join('\n');
  }
}

exports.PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT = PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT;
