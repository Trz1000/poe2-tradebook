<script lang="ts" module>
  let brandLogoCounter = 0;
</script>

<script lang="ts">
  interface Props {
    size?: number;
  }
  let { size = 24 }: Props = $props();
  const uid = `el-bl-${++brandLogoCounter}`;
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 64 64"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
>
  <defs>
    <linearGradient id="{uid}-crest" x1="12" y1="6" x2="52" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#f6e0a8" />
      <stop offset="52%" stop-color="#d4ad64" />
      <stop offset="100%" stop-color="#8b6933" />
    </linearGradient>
    <linearGradient id="{uid}-bg" x1="32" y1="6" x2="32" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#272116" />
      <stop offset="100%" stop-color="#110f0c" />
    </linearGradient>
  </defs>
  <path
    d="M32 4L55 13V31C55 46.2 44.8 55.6 32 60C19.2 55.6 9 46.2 9 31V13L32 4Z"
    fill="url(#{uid}-bg)"
    stroke="url(#{uid}-crest)"
    stroke-width="3"
    stroke-linejoin="round"
  />
  <path
    d="M32 9.5L49.5 16.5V30.8C49.5 42.6 41.6 50.2 32 54C22.4 50.2 14.5 42.6 14.5 30.8V16.5L32 9.5Z"
    stroke="rgba(230, 190, 116, 0.28)"
    stroke-width="1.2"
  />
  <polygon
    points="18,21 31,24.2 31,42.5 18,44.5"
    fill="#2e2619"
    stroke="#e6be74"
    stroke-width="2.2"
    stroke-linejoin="round"
  />
  <polygon
    points="33,24.2 46,21 46,44.5 33,42.5"
    fill="#221c13"
    stroke="#c7a05c"
    stroke-width="2.2"
    stroke-linejoin="round"
  />
  <polygon points="32,20 38.5,31 32,42 25.5,31" fill="url(#{uid}-crest)" stroke="#12100d" stroke-width="1.8" />
  <polygon points="32,26.5 35,31 32,35.5 29,31" fill="#17140f" />
</svg>
