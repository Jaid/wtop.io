// Bun cannot compile Sass, so Sass modules resolve to their bare class names.
await Bun.plugin({
  name: 'sass-modules',
  setup(build) {
    build.onLoad({filter: /\.module\.sass$/}, async ({path}) => {
      const source = await Bun.file(path).text()
      const classNames = new Set(source.matchAll(/^\s*\.([A-Z_a-z][\w-]*)/gm).map(match => match[1]))
      return {
        contents: `export default ${JSON.stringify(Object.fromEntries(classNames.values().map(className => [className, className])))}`,
        loader: 'js',
      }
    })
  },
})
