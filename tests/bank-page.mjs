// A small copy of how a bank's fixed deposit page is laid out.
export const bankPage = ({ one = '7.00', senior3 = '7.75' } = {}) => `<title>x</title><p>Repo 6.00% (+50 bps, 4 Dec)</p><div>Best general rate</div><b>7.50%</b><div>Best senior rate</div><b>8.00%</b><table>
<tr><th>Tenure</th><th>General</th><th>Senior</th><th>Applies to</th><th>Effective</th></tr>
<tr><td>12 months &lt; 15 months Callable</td><td>${one}%</td><td>7.50%</td><td>Below ₹3 crore (retail)</td><td>24 Dec 2026 ✓ verified 30 Dec 2026</td><td>official</td></tr>
<tr><td>36 months &lt; 60 months Callable</td><td>7.25%</td><td>${senior3}%</td><td>Below ₹3 crore (retail)</td><td>24 Dec 2026 ✓ verified 30 Dec 2026</td><td>official</td></tr>
<tr><td>36 months &lt; 60 months Callable</td><td>7.25%</td><td>9.90%</td><td>₹3 crore to below ₹5 crore</td><td>24 Dec 2026</td><td>official</td></tr>
<tr><td>36 months Non-callable</td><td>7.25%</td><td>9.80%</td><td>Below ₹3 crore (retail)</td><td>24 Dec 2026</td><td>official</td></tr>
<tr><td>60 months to 120 months Callable</td><td>7.00%</td><td>7.75%</td><td>Below ₹3 crore (retail)</td><td>24 Dec 2026 ✓ verified 30 Dec 2026</td><td>official</td></tr></table>
<table><tr><td><strong>Yes</strong> (this bank)</td><td>${one}%</td><td>7.50%</td><td>7.25%</td><td>7.00%</td><td>7.50%</td></tr></table>`;
