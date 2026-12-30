# 3D product demos (React)

E-bike, skid steer loader, lawn mower and gas grill: turn, take apart, tap a part, change colour, watch it work.

## Run
Needs Node 18 or newer.

    npm install
    npm run dev       # development server
    npm run build     # production files in dist/
    npm run preview   # check the build

## AR on a phone
The **AR** tab shows a QR code that opens `public/ar.html` on the phone: 3D view, **Assemble**, and AR.

- **Deployed on Vercel:** connect a public **Blob** store to the project (it adds `BLOB_STORE_ID` and `BLOB_WEBHOOK_PUBLIC_KEY`) and
  redeploy. `api/ar.js` then lets the computer upload the model; uploads are deleted after 30 days.
  Anyone with a link can open that model, and until real logins exist the upload is not tied to a user.
- **On your own computer:** `npm run dev` shares the model over Wi-Fi (`arServer.js`, port 5180). Over plain
  http, Android shows AR through Google's viewer, without the Assemble buttons.

Assemble works inside AR only where the browser supports WebXR (Android with Google AR services, over https).

## Layout
    src/App.jsx                  home screen + viewer
    src/components/              React UI (card, toolbar, colour picker, tabs, part detail)
    src/stage/createStage.js     three.js studio: light, camera, touch, taking apart
    src/products/                one file per 3D model and its text; index.js lists them
    public/photos/               product pictures
    scripts/render-photos.mjs    renders the pictures again from the models

## Adding a product
Copy a file in `src/products/`, change its id, text, parts, `build` and `work`, add it to
`src/products/index.js`, then render its picture (add the id to the list in the script).
Ids must not contain `-`, because addresses look like `#product-part`.

## Notes
- `three` is pinned to 0.149.0. The studio edits three.js shaders, so newer versions need code changes.
- The pictures in `public/photos` were re-rendered from the models; they are not the original files.
- Fonts load from Google Fonts.
- The "Electric corner desk" card links to an external page (`src/components/Home.jsx`). Remove it if you don't need it.
- The footer credits Super Major and the part numbers are samples. Change both for your own product.
