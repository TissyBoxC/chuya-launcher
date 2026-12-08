/* 初芽 · SPROUT NETWORK — theme behaviours (no framework dependencies). */
(function () {
  'use strict'

  var body = document.body
  var reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false

  /* Mobile navigation -------------------------------------------------- */

  function setNav(open) {
    body.classList.toggle('ch-nav-open', open)
    document.querySelectorAll('[data-ch-nav-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-expanded', open ? 'true' : 'false')
      btn.setAttribute('aria-label', open ? '关闭侧边栏' : '打开侧边栏')
    })
  }

  document.querySelectorAll('[data-ch-nav-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function (event) {
      event.preventDefault()
      setNav(!body.classList.contains('ch-nav-open'))
    })
  })

  document.querySelectorAll('[data-ch-nav-close]').forEach(function (el) {
    el.addEventListener('click', function () {
      setNav(false)
    })
  })

  document.querySelectorAll('.ch-nav__links a, .ch-navlist a').forEach(function (link) {
    link.addEventListener('click', function () {
      if (window.matchMedia && window.matchMedia('(max-width: 992px)').matches) {
        setNav(false)
      }
    })
  })

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('ch-nav-open')) {
      setNav(false)
    }
  })

  /* Sticky navigation -------------------------------------------------- */

  var nav = document.querySelector('.ch-nav--home')
  function onScroll() {
    if (!nav) return
    nav.classList.toggle('is-scrolled', window.scrollY > 24)
  }
  if (nav) {
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
  }

  /* Scroll reveal ------------------------------------------------------ */

  var revealItems = Array.prototype.slice.call(document.querySelectorAll('.ch-reveal'))
  if (!reduceMotion && 'IntersectionObserver' in window) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
    )
    revealItems.forEach(function (item) {
      observer.observe(item)
    })
  } else {
    revealItems.forEach(function (item) {
      item.classList.add('is-visible')
    })
  }

  /* Clipboard + toast -------------------------------------------------- */

  function toast(message, kind) {
    var host = document.querySelector('.ch-toast-host')
    if (!host) {
      host = document.createElement('div')
      host.className = 'ch-toast-host'
      body.appendChild(host)
    }
    var el = document.createElement('div')
    el.className = 'ch-toast ch-toast--' + (kind || 'success')
    el.innerHTML =
      '<i class="fas fa-' +
      (kind === 'error' ? 'exclamation-circle' : 'check-circle') +
      '" aria-hidden="true"></i><span></span>'
    el.querySelector('span').textContent = message
    host.appendChild(el)
    requestAnimationFrame(function () {
      el.classList.add('is-visible')
    })
    window.setTimeout(function () {
      el.classList.remove('is-visible')
      window.setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el)
      }, 240)
    }, 2400)
  }

  function legacyCopy(text) {
    var input = document.createElement('textarea')
    input.value = text
    input.setAttribute('readonly', '')
    input.style.position = 'fixed'
    input.style.opacity = '0'
    body.appendChild(input)
    input.select()
    var ok = false
    try {
      ok = document.execCommand('copy')
    } catch (error) {
      ok = false
    }
    body.removeChild(input)
    return ok
  }

  document.querySelectorAll('[data-ch-copy]').forEach(function (button) {
    button.addEventListener('click', function () {
      var text = button.getAttribute('data-ch-copy')
      if (!text) return
      var done = function () {
        toast('服务器地址已复制：' + text)
        button.classList.add('is-copied')
        window.setTimeout(function () {
          button.classList.remove('is-copied')
        }, 1600)
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, function () {
          if (legacyCopy(text)) done()
          else toast('复制失败，请手动选择地址', 'error')
        })
      } else if (legacyCopy(text)) {
        done()
      } else {
        toast('复制失败，请手动选择地址', 'error')
      }
    })
  })

  /* Keep the fixed home nav clear of in-page anchors. */
  document.querySelectorAll('a[href^="#ch-"]').forEach(function (link) {
    link.addEventListener('click', function (event) {
      var target = document.querySelector(link.getAttribute('href'))
      if (!target) return
      event.preventDefault()
      var top = target.getBoundingClientRect().top + window.scrollY - 82
      window.scrollTo({ top: top, behavior: reduceMotion ? 'auto' : 'smooth' })
    })
  })

  /* The bundled previewer starts with a white WebGL clear colour. Match the
     theme by selecting its built-in black stage once the React tree mounts. */
  var paintedPreviews = new WeakSet()
  function paintPreviewer() {
    document.querySelectorAll('#previewer').forEach(function (previewer) {
      if (paintedPreviews.has(previewer)) return
      var black = previewer.querySelector('.btn-color.bg-black')
      if (!black) return
      paintedPreviews.add(previewer)
      black.click()
    })
  }
  window.setTimeout(paintPreviewer, 500)
  window.setTimeout(paintPreviewer, 1500)
  if ('MutationObserver' in window) {
    var previewTimer = null
    new MutationObserver(function () {
      if (previewTimer) return
      previewTimer = window.setTimeout(function () {
        previewTimer = null
        paintPreviewer()
      }, 220)
    }).observe(body, { childList: true, subtree: true })
  }

  /* Captcha images alternate between dark and light backgrounds. Sample the
     same-origin bitmap and invert only the light ones so both stay legible. */
  function fixCaptchas() {
    document.querySelectorAll('.ch-auth__body .d-flex img').forEach(function (img) {
      function apply() {
        if (!img.complete || !img.naturalWidth || !img.naturalHeight) return
        try {
          var canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth
          canvas.height = img.naturalHeight
          var context = canvas.getContext('2d', { willReadFrequently: true })
          context.drawImage(img, 0, 0)
          var pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
          var total = 0
          var samples = 0
          for (var i = 0; i < pixels.length; i += 32) {
            total += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3
            samples += 1
          }
          img.classList.toggle('ch-captcha--invert', total / samples > 127)
        } catch (error) {
          img.classList.remove('ch-captcha--invert')
        }
      }
      if (img.complete) apply()
      if (!img.dataset.chCaptchaWatch) {
        img.dataset.chCaptchaWatch = '1'
        img.addEventListener('load', apply)
        if ('MutationObserver' in window) {
          new MutationObserver(apply).observe(img, { attributes: true, attributeFilter: ['src'] })
        }
      }
    })
  }
  window.setTimeout(fixCaptchas, 500)
  window.setTimeout(fixCaptchas, 1500)
  if ('MutationObserver' in window) {
    new MutationObserver(fixCaptchas).observe(body, { childList: true, subtree: true })
  }
})()
