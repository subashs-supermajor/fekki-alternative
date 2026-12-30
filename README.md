# 3D product demos (React)

E-bike, skid steer loader, lawn mower and gas grill: turn, take apart, tap a part, change colour, watch it work.

## Run
Needs Node 18 or newer.

    npm install
    npm run dev       # development server
    npm run build     # production files in dist/
    npm run preview   # check the build

## AR on a phone
The **AR** tab shows a QR code. The phone must be on the same Wi-Fi as the computer, and the app must run with
`npm run dev` or `npm run preview` (`arServer.js` shares the exported model on port 5180; allow Node through
the firewall if asked). iPhone and iPad open it in AR. Android shows it in 3D and needs https for AR.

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
