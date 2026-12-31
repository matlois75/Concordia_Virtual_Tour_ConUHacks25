# Concordia Virtual Tour++ | ConUHacks IX

## Contributors
<table>
  <tr>
    <td align="center">
      <img src="https://github.com/matlois75.png" width="100" height="100" style="border-radius: 50%;">
      <br>
      <a href="https://github.com/matlois75">@matlois75</a>
    </td>
    <td align="center">
      <img src="https://github.com/benyoon1.png" width="100" height="100" style="border-radius: 50%;">
      <br>
      <a href="https://github.com/benyoon1">@benyoon1</a>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="https://github.com/denis-oh.png" width="100" height="100" style="border-radius: 50%;">
      <br>
      <a href="https://github.com/denis-oh">@denis-oh</a>
    </td>
    <td align="center">
      <img src="https://github.com/rickyc0.png" width="100" height="100" style="border-radius: 50%;">
      <br>
      <a href="https://github.com/rickyc0">@rickyc0</a>
    </td>
  </tr>
</table>

## Overview
Currently, Concordia's [virtual tour webpage](https://www.concordia.ca/admissions/visit/virtual-tours/sgw-academic-buildings-learning-spaces.html) is limited, featuring only a single, fixed 360-degree image. We present **Concordia Virtual Tour++**, a fully interactive web app that lets users explore and navigate freely across the campus, using 3D Gaussian Splatting. You can find it at [matlois75.github.io/Concordia_Virtual_Tour_ConUHacks25](https://matlois75.github.io/Concordia_Virtual_Tour_ConUHacks25/). It also has Sting, an AI chatbot that answers questions about Concordia and the space you're viewing (see [AI Chatbot](#ai-chatbot) below).

## Before vs. After
Concordia's current virtual tour is static, while **Virtual Tour++** allows for free movement.

### Before
![Before](public/assets/current_virtual_tour.gif)

### After
![After](public/assets/our_virtual_tour.gif)

**Live Demo:** [YouTube Video](https://youtu.be/A_DX9EN-Qm8?si=9cySosMlBfppZ0zA)

## Running Locally
The site is static: everything it needs is in `public/`. Serve that folder with any local web server (opening `index.html` straight from disk won't load the 3D models). For example, with Python:
```sh
git clone https://github.com/matlois75/Concordia_Virtual_Tour_ConUHacks25.git
cd Concordia_Virtual_Tour_ConUHacks25
python -m http.server 8000 --directory public
```
Then open http://localhost:8000.

## Deployment
Every push to `main` publishes `public/` to GitHub Pages through [.github/workflows/pages.yml](.github/workflows/pages.yml).

## Workflow

### 3D Gaussian Splatting:
Image capture -> COLMAP -> Train -> Get 3D model -> Plug into WebGL Viewer -> Implement controls -> Implement collision detection

### AI Chatbot:
Sting runs on a [Cloudflare Worker](worker/) that sends each question, the recent conversation, and facts from `public/js/concordia-info.json` to a free Workers AI model (Llama 3.1 8B). On Cloudflare's free plan nothing can be billed: once the daily free AI allowance is used up, Sting says it's done for the day until the allowance resets at midnight UTC.

The Worker is deployed by hand, not by the GitHub Pages workflow. After changing anything in `worker/` or `public/js/concordia-info.json`, redeploy it (needs Node.js 22.19 or newer and a free Cloudflare account, no card required):
```sh
cd worker
npx wrangler login
npx wrangler deploy
```
`CHAT_API_URL` at the top of `public/js/chat-manager.js` must match the `workers.dev` URL that `wrangler deploy` prints, followed by `/chat` (update it if you deploy your own copy). The pages allowed to call the Worker are listed in `ALLOWED_ORIGINS` in `worker/src/index.js`.

(The original ConUHacks version ran on a Node.js server calling Hugging Face's Inference API, which has since been retired. That code is in the git history at commit `f50eb67`.)

## Acknowledgements

This project was made possible thanks to the following contributions:

- **[Antimatter15's WebGL 3D Gaussian Splat Viewer](https://github.com/antimatter15/splat)**  
  A WebGL viewer for rendering Gaussian Splatting, which serves as the core technology behind our interactive campus experience.

- **[3D Gaussian Splatting for Real-Time Radiance Field Rendering](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/)**  
  The foundational research paper that enabled the development of high-quality, real-time rendering using Gaussian Splatting.

- **ConUHacks IX Hackathon**  
  This project was developed in under 24 hours as part of ConUHacks IX, where we explored innovative ways to enhance Concordia’s virtual tour experience.
