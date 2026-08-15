#!/bin/bash

# Exit on any error
set -e

echo "🚀 Starting build process for FocusRead Extension..."

# Create a clean dist directory
rm -rf dist
mkdir dist
echo "📁 Created 'dist' directory."

# Copy static assets (HTML, CSS, JSON, images)
cp manifest.json dist/
cp popup.html dist/
cp popup.css dist/
cp content.css dist/
cp -r icons dist/
echo "📄 Copied static assets to 'dist'."

echo "🚀 Notice: Skipping Javascript obfuscation due to network restrictions."
# If you want to obfuscate, run the following commands manually when you have network access:
# npx javascript-obfuscator content.js --output dist/content.js ...

cp content.js dist/
cp popup.js dist/
echo "📄 Copied javascript files to 'dist' (unobfuscated)."


# Zip the final build
echo "📦 Zipping the distribution folder..."
cd dist
zip -r ../focusread-release-1.1.0.zip ./*
cd ..
echo "🎉 Build complete! The file 'focusread-release-1.1.0.zip' is ready to be uploaded to the Chrome Web Store."
