import { chromium, Browser, Page } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import * as fs from 'fs/promises';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AccessibilityIssue {
  id: string;
  description: string;
  impact: string;
  help: string;
  helpUrl: string;
  nodes: Array<{
    html: string;
    target: string[];
    screenshot?: string;
    failureSummary: string;
  }>;
  solution: string;
  codeExample: string;
}

interface TestResult {
  url: string;
  timestamp: string;
  issues: AccessibilityIssue[];
  totalIssues: number;
}

// Solution mappings for common accessibility issues
const getSolution = (ruleId: string, node: any): { solution: string; codeExample: string } => {
  const solutions: Record<string, { solution: string; codeExample: string }> = {
    'color-contrast': {
      solution: 'Ensure text has sufficient color contrast ratio (WCAG AA: 4.5:1 for normal text, 3:1 for large text). Use tools to check contrast and adjust colors accordingly.',
      codeExample: `/* Before - Low contrast */
.button {
  color: #999;
  background: #ccc;
}

/* After - High contrast */
.button {
  color: #000;
  background: #fff;
  /* Or use CSS custom properties */
  color: var(--text-primary);
  background: var(--bg-primary);
}`
    },
    'image-alt': {
      solution: 'Add descriptive alt text to all images. Decorative images should have empty alt="" attribute.',
      codeExample: `<!-- Before -->
<img src="product.jpg">

<!-- After - Informative image -->
<img src="product.jpg" alt="Red cotton t-shirt with logo">

<!-- After - Decorative image -->
<img src="decoration.jpg" alt="">`
    },
    'button-name': {
      solution: 'Ensure buttons have accessible names. Use aria-label, aria-labelledby, or visible text content.',
      codeExample: `<!-- Before -->
<button><span class="icon">×</span></button>

<!-- After -->
<button aria-label="Close dialog">
  <span class="icon" aria-hidden="true">×</span>
</button>

<!-- Or with visible text -->
<button>
  <span class="icon" aria-hidden="true">×</span>
  <span class="sr-only">Close</span>
</button>`
    },
    'link-name': {
      solution: 'Links must have accessible names. Avoid "click here" or "read more" without context.',
      codeExample: `<!-- Before -->
<a href="/article">Click here</a>
<a href="/article"><img src="arrow.png"></a>

<!-- After -->
<a href="/article">Read the full article about accessibility</a>
<a href="/article">
  <img src="arrow.png" alt="Read article">
  <span class="sr-only">Read the full article</span>
</a>`
    },
    'heading-order': {
      solution: 'Headings must be in logical order. Do not skip heading levels (h1 → h2 → h3, not h1 → h3).',
      codeExample: `<!-- Before -->
<h1>Main Title</h1>
<h3>Skipped h2</h3>

<!-- After -->
<h1>Main Title</h1>
<h2>Section Title</h2>
<h3>Subsection Title</h3>`
    },
    'label': {
      solution: 'Form inputs must have associated labels. Use <label> element with for attribute or wrap input in label.',
      codeExample: `<!-- Before -->
<input type="text" name="email">

<!-- After - Method 1: Explicit label -->
<label for="email">Email Address</label>
<input type="text" id="email" name="email">

<!-- After - Method 2: Implicit label -->
<label>
  Email Address
  <input type="text" name="email">
</label>`
    },
    'aria-hidden-focus': {
      solution: 'Do not use aria-hidden="true" on focusable elements. Remove aria-hidden or make element non-focusable.',
      codeExample: `<!-- Before -->
<button aria-hidden="true">Click me</button>

<!-- After -->
<button>Click me</button>

<!-- If element should be hidden from screen readers but not focusable -->
<div aria-hidden="true" tabindex="-1">Decorative content</div>`
    },
    'html-has-lang': {
      solution: 'Add lang attribute to <html> element to declare the page language.',
      codeExample: `<!-- Before -->
<html>

<!-- After -->
<html lang="en">

<!-- For other languages -->
<html lang="es">
<html lang="fr">`
    },
    'page-has-heading-one': {
      solution: 'Pages should have one main h1 heading that describes the page content.',
      codeExample: `<!-- Before -->
<body>
  <h2>Welcome</h2>
</body>

<!-- After -->
<body>
  <h1>Welcome to Our Store</h1>
  <h2>Featured Products</h2>
</body>`
    },
    'keyboard': {
      solution: 'All interactive elements must be keyboard accessible. Ensure focusable elements can be reached and activated with keyboard.',
      codeExample: `/* Before - Not keyboard accessible */
.custom-button {
  cursor: pointer;
}

/* After - Keyboard accessible */
.custom-button {
  cursor: pointer;
}
.custom-button:focus {
  outline: 2px solid #0066cc;
  outline-offset: 2px;
}

<!-- Ensure element is focusable -->
<button class="custom-button">Click me</button>
<!-- Not -->
<div class="custom-button" onclick="...">Click me</div>`
    }
  };

  const defaultSolution = {
    solution: `Review the accessibility rule "${ruleId}" and ensure the element meets WCAG guidelines. Check the help URL for detailed information.`,
    codeExample: `<!-- Review the element structure and ensure it follows accessibility best practices -->
<!-- Check: ${ruleId} -->
${node.html || '<element>...</element>'}`
  };

  return solutions[ruleId] || defaultSolution;
};

async function captureElementScreenshot(page: Page, selector: string, issueId: string, index: number): Promise<string | null> {
  try {
    // Try to find the element
    const element = await page.locator(selector).first();
    
    if (await element.count() === 0) {
      console.warn(`Element not found for selector: ${selector}`);
      return null;
    }

    // Scroll element into view
    await element.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500); // Wait for any animations

    // Capture screenshot of the element
    const screenshotDir = path.join(__dirname, '..', 'reports', 'screenshots');
    await fs.mkdir(screenshotDir, { recursive: true });
    
    const screenshotPath = path.join(screenshotDir, `issue-${issueId}-${index}.png`);
    await element.screenshot({ path: screenshotPath });
    
    // Return relative path for HTML
    return `screenshots/issue-${issueId}-${index}.png`;
  } catch (error) {
    console.error(`Error capturing screenshot for ${selector}:`, error);
    return null;
  }
}

async function testAccessibility(url: string, password?: string): Promise<TestResult> {
  console.log(`Starting accessibility test for: ${url}`);
  
  const browser: Browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page: Page = await context.newPage();

  try {
    // Navigate to the page
    console.log('Navigating to page...');
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    
    // Check for password protection (common patterns including Shopify)
    const passwordSelectors = [
      'input[type="password"]',
      'input[name*="password" i]',
      'input[id*="password" i]',
      'input[placeholder*="password" i]',
      '#Password',
      'input.Password'
    ];
    
    let isPasswordProtected = false;
    let passwordInput = null;
    
    for (const selector of passwordSelectors) {
      const locator = page.locator(selector);
      if (await locator.count() > 0) {
        isPasswordProtected = true;
        passwordInput = locator.first();
        break;
      }
    }
    
    if (isPasswordProtected && password) {
      console.log('Password protection detected. Entering password...');
      try {
        if (passwordInput) {
          await passwordInput.waitFor({ state: 'visible', timeout: 5000 });
          await passwordInput.fill(password);
          await page.waitForTimeout(500);
          
          // Try to find and click submit button (Shopify uses "Enter" button)
          const submitSelectors = [
            'button[type="submit"]',
            'input[type="submit"]',
            'button:has-text("Enter")',
            'button:has-text("Submit")',
            'button:has-text("Continue")',
            'form button',
            'button[form]'
          ];
          
          let submitted = false;
          for (const selector of submitSelectors) {
            const submitButton = page.locator(selector).first();
            if (await submitButton.count() > 0) {
              await submitButton.click();
              await page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
              submitted = true;
              console.log('Password entered successfully.');
              break;
            }
          }
          
          if (!submitted) {
            // Try pressing Enter
            await passwordInput.press('Enter');
            await page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
            console.log('Password entered successfully (via Enter key).');
          }
          
          // Wait a bit for page to load after password entry
          await page.waitForTimeout(2000);
        }
      } catch (error) {
        console.warn('Could not automatically enter password. Please enter it manually or check the selector.');
        console.warn('Waiting 10 seconds for manual password entry...');
        await page.waitForTimeout(10000);
      }
    } else if (isPasswordProtected && !password) {
      console.warn('⚠️  Password protection detected but no password provided.');
      console.warn('Please provide password via environment variable STORE_PASSWORD or as second argument.');
      console.warn('Waiting 30 seconds for manual password entry...');
      await page.waitForTimeout(30000);
    }
    
    // Wait for page to be fully loaded
    await page.waitForTimeout(2000);

    // Run accessibility check with axe-core
    console.log('Running accessibility checks...');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    
    const violations = results.violations;

    console.log(`Found ${violations.length} accessibility violations`);

    // Process violations and capture screenshots
    const issues: AccessibilityIssue[] = [];
    
    for (let i = 0; i < violations.length; i++) {
      const violation = violations[i];
      console.log(`Processing violation ${i + 1}/${violations.length}: ${violation.id}`);
      
      const nodeIssues = [];
      
      for (let j = 0; j < violation.nodes.length; j++) {
        const node = violation.nodes[j];
        // Convert target to string array (handle different selector types)
        const targetArray = Array.isArray(node.target) 
          ? node.target.map(t => typeof t === 'string' ? t : JSON.stringify(t))
          : [String(node.target)];
        const selector = targetArray.join(' > ');
        
        // Capture screenshot
        const screenshot = await captureElementScreenshot(page, selector, violation.id, j);
        
        const solution = getSolution(violation.id, node);
        
        nodeIssues.push({
          html: node.html,
          target: targetArray,
          screenshot: screenshot || undefined,
          failureSummary: node.failureSummary || ''
        });
      }

      const solution = getSolution(violation.id, violation.nodes[0] || {});
      
      issues.push({
        id: violation.id,
        description: violation.description,
        impact: violation.impact || 'unknown',
        help: violation.help,
        helpUrl: violation.helpUrl,
        nodes: nodeIssues,
        solution: solution.solution,
        codeExample: solution.codeExample
      });
    }

    const result: TestResult = {
      url,
      timestamp: new Date().toISOString(),
      issues,
      totalIssues: issues.reduce((sum, issue) => sum + issue.nodes.length, 0)
    };

    return result;
  } finally {
    await context.close();
    await browser.close();
  }
}

function generateHTMLReport(result: TestResult): string {
  const issuesHTML = result.issues.map((issue, issueIndex) => {
    const nodesHTML = issue.nodes.map((node, nodeIndex) => {
      const screenshotHTML = node.screenshot 
        ? `<div class="screenshot">
            <h4>Screenshot of Issue:</h4>
            <img src="${node.screenshot}" alt="Screenshot of accessibility issue" />
          </div>`
        : '<p class="no-screenshot">Screenshot not available</p>';

      const selectorDisplay = node.target.join(' > ');

      return `
        <div class="node-issue">
          <h4>Element ${nodeIndex + 1}</h4>
          <div class="element-info">
            <p><strong>Selector:</strong> <code>${selectorDisplay}</code></p>
            <p><strong>HTML:</strong></p>
            <pre><code>${escapeHtml(node.html)}</code></pre>
            <p><strong>Issue Summary:</strong></p>
            <p>${escapeHtml(node.failureSummary)}</p>
          </div>
          ${screenshotHTML}
        </div>
      `;
    }).join('');

    return `
      <div class="issue-card">
        <div class="issue-header">
          <h3>
            <span class="issue-id">${issue.id}</span>
            <span class="impact-badge impact-${issue.impact}">${issue.impact.toUpperCase()}</span>
          </h3>
          <p class="issue-description">${escapeHtml(issue.description)}</p>
          <p class="issue-help">${escapeHtml(issue.help)}</p>
          <p><a href="${issue.helpUrl}" target="_blank">Learn more about this rule →</a></p>
        </div>
        
        <div class="nodes-container">
          ${nodesHTML}
        </div>
        
        <div class="solution-section">
          <h4>How to Fix:</h4>
          <p class="solution-text">${escapeHtml(issue.solution)}</p>
          <h5>Code Example:</h5>
          <pre class="code-example"><code>${escapeHtml(issue.codeExample)}</code></pre>
        </div>
      </div>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Accessibility Report - ${result.url}</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
      line-height: 1.6;
      color: #333;
      background: #f5f5f5;
      padding: 20px;
    }
    
    .container {
      max-width: 1200px;
      margin: 0 auto;
      background: white;
      padding: 30px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    
    .header {
      border-bottom: 3px solid #0066cc;
      padding-bottom: 20px;
      margin-bottom: 30px;
    }
    
    .header h1 {
      color: #0066cc;
      margin-bottom: 10px;
    }
    
    .summary {
      display: flex;
      gap: 20px;
      margin-top: 20px;
      flex-wrap: wrap;
    }
    
    .summary-item {
      background: #f8f9fa;
      padding: 15px;
      border-radius: 4px;
      flex: 1;
      min-width: 200px;
    }
    
    .summary-item strong {
      display: block;
      font-size: 24px;
      color: #0066cc;
      margin-bottom: 5px;
    }
    
    .issue-card {
      border: 1px solid #ddd;
      border-radius: 8px;
      padding: 25px;
      margin-bottom: 30px;
      background: #fff;
    }
    
    .issue-header {
      border-bottom: 2px solid #eee;
      padding-bottom: 15px;
      margin-bottom: 20px;
    }
    
    .issue-header h3 {
      display: flex;
      align-items: center;
      gap: 15px;
      margin-bottom: 10px;
      flex-wrap: wrap;
    }
    
    .issue-id {
      font-family: 'Courier New', monospace;
      color: #666;
    }
    
    .impact-badge {
      padding: 4px 12px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: bold;
    }
    
    .impact-critical {
      background: #dc3545;
      color: white;
    }
    
    .impact-serious {
      background: #fd7e14;
      color: white;
    }
    
    .impact-moderate {
      background: #ffc107;
      color: #333;
    }
    
    .impact-minor {
      background: #17a2b8;
      color: white;
    }
    
    .impact-unknown {
      background: #6c757d;
      color: white;
    }
    
    .issue-description {
      font-size: 16px;
      margin: 10px 0;
      color: #555;
    }
    
    .issue-help {
      color: #666;
      margin: 10px 0;
    }
    
    .nodes-container {
      margin: 20px 0;
    }
    
    .node-issue {
      border: 1px solid #e0e0e0;
      border-radius: 4px;
      padding: 15px;
      margin-bottom: 15px;
      background: #fafafa;
    }
    
    .node-issue h4 {
      color: #0066cc;
      margin-bottom: 10px;
    }
    
    .element-info {
      margin-bottom: 15px;
    }
    
    .element-info code {
      background: #f0f0f0;
      padding: 2px 6px;
      border-radius: 3px;
      font-family: 'Courier New', monospace;
      font-size: 14px;
    }
    
    .element-info pre {
      background: #2d2d2d;
      color: #f8f8f2;
      padding: 15px;
      border-radius: 4px;
      overflow-x: auto;
      margin: 10px 0;
    }
    
    .element-info pre code {
      background: none;
      padding: 0;
      color: inherit;
    }
    
    .screenshot {
      margin: 15px 0;
      border: 1px solid #ddd;
      border-radius: 4px;
      padding: 10px;
      background: white;
    }
    
    .screenshot img {
      max-width: 100%;
      height: auto;
      border: 1px solid #ccc;
      border-radius: 4px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.1);
    }
    
    .no-screenshot {
      color: #999;
      font-style: italic;
      padding: 10px;
      background: #f9f9f9;
      border-radius: 4px;
    }
    
    .solution-section {
      background: #e8f5e9;
      border-left: 4px solid #4caf50;
      padding: 20px;
      margin-top: 20px;
      border-radius: 4px;
    }
    
    .solution-section h4 {
      color: #2e7d32;
      margin-bottom: 10px;
    }
    
    .solution-section h5 {
      color: #388e3c;
      margin-top: 15px;
      margin-bottom: 10px;
    }
    
    .solution-text {
      color: #1b5e20;
      margin-bottom: 15px;
    }
    
    .code-example {
      background: #2d2d2d;
      color: #f8f8f2;
      padding: 15px;
      border-radius: 4px;
      overflow-x: auto;
      margin-top: 10px;
    }
    
    .code-example code {
      font-family: 'Courier New', monospace;
      font-size: 14px;
      line-height: 1.5;
    }
    
    @media print {
      body {
        background: white;
      }
      
      .container {
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🔍 Accessibility Test Report</h1>
      <p><strong>URL:</strong> <a href="${result.url}" target="_blank">${result.url}</a></p>
      <p><strong>Test Date:</strong> ${new Date(result.timestamp).toLocaleString()}</p>
      
      <div class="summary">
        <div class="summary-item">
          <strong>${result.issues.length}</strong>
          <span>Unique Issues</span>
        </div>
        <div class="summary-item">
          <strong>${result.totalIssues}</strong>
          <span>Total Violations</span>
        </div>
        <div class="summary-item">
          <strong>${result.issues.filter(i => i.impact === 'critical' || i.impact === 'serious').length}</strong>
          <span>Critical/Serious</span>
        </div>
      </div>
    </div>
    
    <div class="issues-container">
      ${issuesHTML}
    </div>
  </div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

async function main() {
  const url = process.argv[2] || 'https://andreastg.myshopify.com/';
  const password = process.argv[3] || process.env.STORE_PASSWORD;
  
  console.log('='.repeat(60));
  console.log('Accessibility Report Generator');
  console.log('='.repeat(60));
  
  try {
    // Run accessibility test
    const result = await testAccessibility(url, password);
    
    // Generate HTML report
    console.log('Generating HTML report...');
    const htmlReport = generateHTMLReport(result);
    
    // Save report
    const reportsDir = path.join(__dirname, '..', 'reports');
    await fs.mkdir(reportsDir, { recursive: true });
    
    const reportPath = path.join(reportsDir, `accessibility-report-${Date.now()}.html`);
    await fs.writeFile(reportPath, htmlReport, 'utf-8');
    
    console.log('\n' + '='.repeat(60));
    console.log('✅ Report Generated Successfully!');
    console.log('='.repeat(60));
    console.log(`📊 Total Issues Found: ${result.totalIssues}`);
    console.log(`📁 Report saved to: ${reportPath}`);
    
    // Automatically open the report in the default browser
    try {
      const absolutePath = path.resolve(reportPath);
      const platform = process.platform;
      
      let openCommand: string;
      if (platform === 'win32') {
        openCommand = `start "" "${absolutePath}"`;
      } else if (platform === 'darwin') {
        openCommand = `open "${absolutePath}"`;
      } else {
        openCommand = `xdg-open "${absolutePath}"`;
      }
      
      await execAsync(openCommand);
      console.log(`🌐 Opening report in your default browser...`);
    } catch (error) {
      console.log(`\n📖 To view the report, open this file in your browser:`);
      console.log(`   ${path.resolve(reportPath)}`);
      console.log(`\n   Or double-click the file in your file explorer.`);
    }
    
    console.log('='.repeat(60));
    
  } catch (error) {
    console.error('Error generating report:', error);
    process.exit(1);
  }
}

main();

