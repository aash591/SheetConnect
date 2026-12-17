const colors = require('tailwindcss/colors');
const plugin = require('tailwindcss/plugin');

const darkNeutral = {
	50: '#19221d',
	100: '#232e27',
	200: '#35443c',
	300: '#4e6056',
	400: '#95a99d',
	500: '#a4b7ab',
	600: '#b2c2b8',
	700: '#c5d1c9',
	800: '#d6e0d9',
	900: '#e8efe9',
	950: '#f5f8f6',
};

const statusColors = ['red', 'amber', 'emerald', 'blue', 'green', 'yellow', 'purple', 'indigo', 'cyan', 'orange', 'teal', 'sky', 'violet', 'pink'];
const tintStrength = { 50: 0.12, 100: 0.2, 200: 0.38, 300: 0.55 };
const darkPalette = {};

function channels(hex) {
	return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

function colorToken(name, light, dark) {
	darkPalette[`--${name}`] = dark.join(' ');
	return `rgb(var(--${name}, ${channels(light).join(' ')}) / <alpha-value>)`;
}

function mix(from, to, weight) {
	return from.map((channel, i) => Math.round(channel + (to[i] - channel) * weight));
}

const themeColors = {};
for (const name of ['slate', 'gray']) {
	themeColors[name] = Object.fromEntries(Object.entries(darkNeutral).map(([shade, dark]) => [
		shade, colorToken(`${name}-${shade}`, colors[name][shade], channels(dark)),
	]));
}

themeColors.status = {};
for (const name of statusColors) {
	const tint = channels(colors[name][500]);
	themeColors[name] = Object.fromEntries(Object.entries(tintStrength).map(([shade, weight]) => [
		shade, colorToken(`${name}-${shade}`, colors[name][shade], mix([31, 40, 36], tint, weight)),
	]));
	themeColors.status[name] = colorToken(`status-${name}`, colors[name][700], mix(tint, [255, 255, 255], 0.52));
}

/** @type {import('tailwindcss').Config} */
module.exports = {
	darkMode: ['selector', '.dark-mode'],
	content: [
		'./src/pages/**/*.{js,ts,jsx,tsx,mdx}',
		'./src/components/**/*.{js,ts,jsx,tsx,mdx}',
		'./src/app/**/*.{js,ts,jsx,tsx,mdx}',
	],
	theme: {
		extend: {
			fontFamily: {
				sans: ['Segoe UI', 'system-ui', 'sans-serif']
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)'
			},
			colors: {
				...themeColors,
				background: 'hsl(var(--background) / <alpha-value>)',
				foreground: 'hsl(var(--foreground) / <alpha-value>)',
				card: {
					DEFAULT: 'hsl(var(--card) / <alpha-value>)',
					foreground: 'hsl(var(--card-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				primary: {
					DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
					foreground: 'hsl(var(--primary-foreground) / <alpha-value>)',
					hover: 'hsl(var(--primary-hover) / <alpha-value>)',
					soft: 'hsl(var(--primary-soft) / <alpha-value>)',
					line: 'hsl(var(--primary-line) / <alpha-value>)'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				chart: {
					'1': 'hsl(var(--chart-1))',
					'2': 'hsl(var(--chart-2))',
					'3': 'hsl(var(--chart-3))',
					'4': 'hsl(var(--chart-4))',
					'5': 'hsl(var(--chart-5))'
				}
			}
		},
		animation: {
			'fade-in': 'fadeIn 0.3s ease-out forwards',
			'slide-up': 'slideUp 0.4s ease-out forwards',
			'shimmer': 'shimmer 2s infinite linear',
		},
		keyframes: {
			fadeIn: {
				from: { opacity: '0', transform: 'translateY(10px)' },
				to: { opacity: '1', transform: 'translateY(0)' },
			},
			slideUp: {
				from: { opacity: '0', transform: 'translateY(20px)' },
				to: { opacity: '1', transform: 'translateY(0)' },
			},
			shimmer: {
				'0%': { transform: 'translateX(-100%)' },
				'100%': { transform: 'translateX(100%)' }
			}
		}
	},
	plugins: [
		require('tailwindcss-animate'),
		plugin(({ addBase }) => addBase({ '.dark-mode': darkPalette })),
	],
}



