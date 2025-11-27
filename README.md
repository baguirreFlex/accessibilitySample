# Accessibility Report Generator

An automated accessibility testing tool that uses axe DevTools to scan websites and generate comprehensive HTML reports with screenshots, issue descriptions, and code solutions.

## Features

- 🔍 **Automated Accessibility Testing** - Uses axe-core with Playwright for comprehensive accessibility scanning
- 📸 **Element Screenshots** - Automatically captures screenshots of problematic elements
- 📝 **Detailed Reports** - Generates beautiful HTML reports with:
  - Issue descriptions and impact levels
  - Screenshots of each problematic element
  - HTML code of the element
  - Step-by-step solutions
  - Code examples showing how to fix issues
- 🎯 **Code Solutions** - Provides ready-to-use code examples for common accessibility issues

## Prerequisites

- Node.js 18+ 
- npm or yarn

## Installation

1. Install dependencies:
```bash
npm install
```

2. Install Playwright browsers:
```bash
npx playwright install chromium
```

## Usage

### Basic Usage

Test a URL (defaults to https://andreastg.myshopify.com/):
```bash
npm run dev
```

Or test a specific URL:
```bash
npm run dev https://example.com
```

### Password-Protected Pages

For password-protected pages (like Shopify stores), provide the password:

```bash
npm run dev https://example.com mypassword
```

Or use an environment variable:
```bash
STORE_PASSWORD=mypassword npm run dev https://example.com
```

**Note:** If no password is provided and a password prompt is detected, the tool will wait 30 seconds for manual entry.

### Production Build

Build and run:
```bash
npm run build
npm start https://example.com
```

## Report Output

Reports are generated in the `reports/` directory with:
- HTML report file: `accessibility-report-[timestamp].html`
- Screenshots folder: `screenshots/issue-[id]-[index].png`

### Opening the Report

The report will **automatically open in your default browser** after generation.

**Manual Methods:**

1. **Double-click** the HTML file in your file explorer
2. **Right-click** the file → "Open with" → Choose your browser
3. **Command line:**
   - Windows: `start reports\accessibility-report-[timestamp].html`
   - Mac: `open reports/accessibility-report-[timestamp].html`
   - Linux: `xdg-open reports/accessibility-report-[timestamp].html`
4. **Drag and drop** the HTML file into any browser window
5. **From browser:** File → Open → Navigate to the reports folder

## Report Features

Each report includes:

1. **Summary Section**
   - Total unique issues
   - Total violations
   - Critical/Serious issues count

2. **Issue Details**
   - Issue ID and description
   - Impact level (Critical, Serious, Moderate, Minor)
   - Help text and documentation links
   - Element selector and HTML code
   - Screenshot of the problematic element
   - Failure summary

3. **Solutions**
   - Step-by-step fix instructions
   - Before/After code examples
   - Best practices

## Supported Accessibility Rules

The tool provides solutions for common issues including:

- Color contrast violations
- Missing image alt text
- Button/link naming issues
- Heading order problems
- Form label associations
- ARIA attribute issues
- Keyboard accessibility
- Language declarations
- And more...

## Configuration

### Customizing Solutions

Edit `src/index.ts` and modify the `getSolution()` function to add custom solutions for specific rules.

### Screenshot Settings

Screenshot capture can be customized in the `captureElementScreenshot()` function:
- Adjust wait times for animations
- Change screenshot quality
- Modify screenshot directory

### Report Styling

The HTML report template is in the `generateHTMLReport()` function. Modify the CSS styles to match your branding.

## Troubleshooting

### Page Requires Authentication

If the page requires login, you may need to modify the code to:
1. Navigate to a login page first
2. Fill in credentials
3. Wait for authentication
4. Then navigate to the target page

### Password-Protected Pages

For password-protected pages (like Shopify stores), you'll need to handle the password entry. You can modify the code to:
1. Detect password prompts
2. Enter credentials if available
3. Or provide credentials via environment variables

### Element Not Found

If screenshots fail because elements aren't found:
- The selector might be dynamic
- The element might be hidden
- The page might need more time to load

Check the console output for warnings.

## Example Output

The generated report will look like:

```
🔍 Accessibility Test Report
URL: https://example.com
Test Date: 12/15/2024, 3:45:00 PM

Summary:
- 5 Unique Issues
- 12 Total Violations
- 3 Critical/Serious

[Issue Cards with screenshots and solutions...]
```

## Contributing

Feel free to extend this tool by:
- Adding more solution mappings
- Improving screenshot capture
- Enhancing report styling
- Adding support for multiple pages
- Implementing CI/CD integration

## License

MIT

