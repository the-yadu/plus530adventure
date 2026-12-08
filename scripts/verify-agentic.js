import fs from 'fs';
import path from 'path';

const htmlPath = path.resolve('dist/index.html');
if (!fs.existsSync(htmlPath)) {
  console.error('Error: dist/index.html does not exist. Run pnpm build first.');
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');

// 1. Verify H1 tag
const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
if (!h1Match) {
  console.error('FAIL: No <h1> tag found in dist/index.html');
  process.exit(1);
}
console.log('PASS: <h1> found:', h1Match[1].replace(/<[^>]+>/g, '').trim());

// 2. Verify H2 and H3 tags
const h2Matches = html.match(/<h2[^>]*>[\s\S]*?<\/h2>/gi) || [];
const h3Matches = html.match(/<h3[^>]*>[\s\S]*?<\/h3>/gi) || [];
if (h2Matches.length === 0 || h3Matches.length === 0) {
  console.error(`FAIL: Missing heading hierarchy. Found ${h2Matches.length} H2 tags and ${h3Matches.length} H3 tags.`);
  process.exit(1);
}
console.log(`PASS: Found ${h2Matches.length} H2 tags and ${h3Matches.length} H3 tags.`);

// 3. Verify static raw text length (>500 chars)
const textContent = html.replace(/<script[\s\S]*?<\/script>/gi, '')
                        .replace(/<style[\s\S]*?<\/style>/gi, '')
                        .replace(/<[^>]+>/g, ' ')
                        .replace(/\s+/g, ' ')
                        .trim();

if (textContent.length < 500) {
  console.error('FAIL: Static HTML text length is under 500 characters.');
  process.exit(1);
}
console.log(`PASS: Raw static HTML text length: ${textContent.length} characters.`);

// 4. Verify JSON-LD schemas
if (!html.includes('"WebSite"') || !html.includes('"Organization"')) {
  console.error('FAIL: Missing WebSite or Organization JSON-LD schema.');
  process.exit(1);
}
console.log('PASS: WebSite and Organization JSON-LD schemas verified.');

// 5. Verify Cashfree compliance pages
const compliancePages = [
  { path: 'dist/terms-and-conditions/index.html', requiredPhrases: ['Bangalore, Karnataka', 'Cashfree'] },
  { path: 'dist/privacy-policy/index.html', requiredPhrases: ['Cashfree Payments India Pvt. Ltd.', 'Zero-Card-Storage'] },
  { path: 'dist/shipping-policy/index.html', requiredPhrases: ['24 to 48', 'expedition'] },
  { path: 'dist/refund-policy/index.html', requiredPhrases: ['5 to 7 working days', 'original payment source'] },
  { path: 'dist/contact/index.html', requiredPhrases: ['+91 93532 10349', 'Bangalore, Karnataka, India'] },
];

console.log('\nVerifying Cashfree compliance pages:');
for (const { path: relPath, requiredPhrases } of compliancePages) {
  const filePath = path.resolve(relPath);
  if (!fs.existsSync(filePath)) {
    console.error(`FAIL: Compliance page does not exist: ${relPath}`);
    process.exit(1);
  }

  const pageHtml = fs.readFileSync(filePath, 'utf8');

  // Verify valid <h1>
  const pageH1Match = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Title = pageH1Match ? pageH1Match[1].replace(/<[^>]+>/g, '').trim() : '';
  if (!h1Title) {
    console.error(`FAIL: No valid <h1> tag found in ${relPath}`);
    process.exit(1);
  }

  // Verify static raw text length (>500 chars)
  const pageText = pageHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (pageText.length < 500) {
    console.error(`FAIL: Static HTML text length is under 500 characters in ${relPath} (${pageText.length} chars).`);
    process.exit(1);
  }

  // Verify semantic phrases
  for (const phrase of requiredPhrases) {
    if (!pageHtml.includes(phrase)) {
      console.error(`FAIL: Required compliance phrase "${phrase}" missing from ${relPath}`);
      process.exit(1);
    }
  }

  console.log(`PASS: ${relPath} (<h1>: "${h1Title}", text: ${pageText.length} chars, verified compliance clauses)`);
}

// 6. Verify dedicated /book CRM booking route and tour/timeline Book Now links
const bookPath = path.resolve('dist/book/index.html');
if (!fs.existsSync(bookPath)) {
  console.error('FAIL: Dedicated booking page dist/book/index.html does not exist.');
  process.exit(1);
}
const bookHtml = fs.readFileSync(bookPath, 'utf8');
if (!bookHtml.includes('id="booking-form"') || bookHtml.includes('api.web3forms.com') || bookHtml.includes('access_key')) {
  console.error('FAIL: dist/book/index.html must contain booking-form and must not embed Web3Forms.');
  process.exit(1);
}
console.log('PASS: dist/book/index.html verified (CRM booking form present, no Web3Forms).');

const timelineHtml = fs.readFileSync(path.resolve('dist/timeline/index.html'), 'utf8');
if (timelineHtml.includes('/contact?adventure=')) {
  console.error('FAIL: dist/timeline/index.html still routes booking links to /contact.');
  process.exit(1);
}
const sampleCarTourHtml = fs.readFileSync(path.resolve('dist/car-tours/bhutan-overland/index.html'), 'utf8');
if (!sampleCarTourHtml.includes('/book?adventure=bhutan-overland') || sampleCarTourHtml.includes('/contact?adventure=')) {
  console.error('FAIL: Car tour page Book Now links must point to /book?adventure=...');
  process.exit(1);
}
const sampleMotoTourHtml = fs.readFileSync(path.resolve('dist/motorcycle-tours/rajasthan-royal-motorcycle-tour/index.html'), 'utf8');
if (!sampleMotoTourHtml.includes('/book?adventure=rajasthan-royal-motorcycle-tour') || sampleMotoTourHtml.includes('/contact?adventure=')) {
  console.error('FAIL: Motorcycle tour page Book Now links must point to /book?adventure=...');
  process.exit(1);
}
console.log('PASS: Tour and timeline booking CTAs route to /book.');

console.log('\nAll Agentic Verification Checks Passed Successfully!');

