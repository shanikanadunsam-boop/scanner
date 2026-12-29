# Surgical Record Scanner (free version)
No server, no API key, no paid service. Everything is in the `site` folder.

Three buttons on the left side (**Add**, **Check**, **Save**) jump to each task; **Next** buttons walk you through them. **Delete all** is at the top.

## Deleting after sending (only checked records are sent)
- Google Sheet: deleted automatically once the sheet confirms. If any were skipped as duplicates, you are asked first.
- CSV / Excel: a browser cannot confirm a download was saved, so you are asked before deletion.
- Deletion is from this browser only. Photos in your phone's gallery and downloaded files are not removed.

## Run in VS Code
1. File > Open Folder > `surgical-scanner-free`.
2. Terminal > New Terminal:  `python -m http.server 3000 --directory site`  (on Mac/Linux use `python3`).
3. Open http://localhost:3000.

Do not double-click index.html: the reader does not load from a file.

## Manual test
1. Upload all the .jpg files in `test-data` (100 fictional, clearly printed records).
2. Start scanning. It reads one at a time; try Pause and Start.
3. Compare fields with the photo, then press "Correct, next record" on a few.
4. Download CSV.
5. Choose `test-data/sample-register.xlsx` and add to an Excel copy. Add the copy again: it should say "Nothing new".
6. Type it in: add one record without a photo.
7. Take photo: allow the camera and capture a printed record.

## Host free on Netlify
1. Sign up at netlify.com (Free plan).
2. Go to https://app.netlify.com/drop and drag in the **site** folder only (not test-data).
3. Sign in to keep the site, then open the https address on your computer and phone.
4. To update: your site > Deploys > drag the folder in again.

The Free plan has a monthly credit allowance (deploys and traffic use it). If it runs out, the site pauses until the next month, so avoid needless redeploys. The reader is several MB on first use, then cached.

## Google Sheet by link (free, one-time setup)
1. Your sheet needs these headings in one row: Date, Name, BHT Number, Age, Sex, Nature of Surgery, Outcome, Indication, ICD 10 Classification.
2. https://script.google.com > New project > paste `google-apps-script/Code.gs` > Save.
3. Project Settings > Script Properties > add `SECRET` = a long random passcode.
4. Deploy > New deployment > Web app. Execute as **Me**, access **Anyone**. Authorise.
5. On the website enter your sheet link and passcode. The web app URL and the tab name (`Sheet1`) are set at the top of `site/app.js`; change them there if you redeploy to a new URL.

Anyone with that URL and passcode can write to sheets your account can edit: keep them private, ideally use a separate Google account. Test on a copy of your sheet first.

## Limits
- Reads printed or typed English with labels ("Name: ..."). Handwriting and table layouts mostly fail: type from the photo instead, using "Text read from photo" to copy what it did read.
- Dates are read as day/month/year.
- ICD-10 is filled only if written, or for a few common indications. Always check it.
- Excel: check the updated copy; charts, pivot tables or complex formatting may be lost.
- Records stay in one browser on one device. They do not sync.

## Patient data
The website is public, but each visitor's records stay in their own browser. Sending to Google Sheets uploads names and BHT numbers to Google. Get hospital or ethics approval before using real records, and check the Personal Data Protection Act (No. 9 of 2022). Use "Delete all" to wipe the device.
