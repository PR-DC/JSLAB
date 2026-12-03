/**
 * @file Tabs, based on https://github.com/adamschwartz/chrome-tabs
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 * @version 0.0.1
 */

(function(window, factory) {
  if(typeof define == 'function' && define.amd) {
    define(['draggabilly'], function(Draggabilly) { factory(window, Draggabilly); });
  } else if(typeof module == 'object' && module.exports) {
    module.exports = factory(window, require('draggabilly'));
  } else {
    window.PRDC_TABS = factory(window, window.Draggabilly);
  }
})(window, function(window, Draggabilly) {
  const TAB_CONTENT_MARGIN = 9;
  const TAB_CONTENT_OVERLAP_DISTANCE = 1;

  const TAB_OVERLAP_DISTANCE = (TAB_CONTENT_MARGIN * 2) + TAB_CONTENT_OVERLAP_DISTANCE;

  const TAB_CONTENT_MIN_WIDTH = 24;
  const TAB_CONTENT_MAX_WIDTH = 240;

  const TAB_SIZE_SMALL = 84;
  const TAB_SIZE_SMALLER = 60;
  const TAB_SIZE_MINI = 48;

  const noop = function(_) {};

  const closest = function(value, array) {
    let closest = Infinity;
    let closestIndex = -1;

    array.forEach(function(v, i) {
      if(Math.abs(value - v) < closest) {
        closest = Math.abs(value - v);
        closestIndex = i;
      }
    });

    return closestIndex;
  };

  const tabTemplate = `
    <div class="tab">
      <div class="tab-dividers"></div>
      <div class="tab-background">
        <svg version="1.1" xmlns="http://www.w3.org/2000/svg"><defs><symbol id="tab-geometry-left" viewBox="0 0 214 36"><path d="M17 0h197v36H0v-2c4.5 0 9-3.5 9-8V8c0-4.5 3.5-8 8-8z"/></symbol><symbol id="tab-geometry-right" viewBox="0 0 214 36"><use xlink:href="#tab-geometry-left"/></symbol><clipPath id="crop"><rect class="mask" width="100%" height="100%" x="0"/></clipPath></defs><svg width="52%" height="100%"><use xlink:href="#tab-geometry-left" width="214" height="36" class="tab-geometry"/></svg><g transform="scale(-1, 1)"><svg width="52%" height="100%" x="-100%" y="0"><use xlink:href="#tab-geometry-right" width="214" height="36" class="tab-geometry"/></svg></g></svg>
      </div>
      <div class="tab-content">
        <div class="tab-favicon"></div>
        <div class="tab-title"></div>
        <div class="tab-drag-handle"></div>
        <div class="tab-saved"></div>
        <div title="Close tab" class="tab-close"></div>
      </div>
    </div>
  `;

  const defaultTapProperties = {
    title: 'New tab',
    favicon: false
  };

  let instanceId = 0;

  /**
   * Manages tab creation, selection, layout, and reordering for an attached tab strip.
   */
  class PRDC_TABS {

    /**
     * Initializes the collections used for tab dragging.
     */
    constructor() {
      this.draggabillies = [];
    }

    /**
     * Attaches the controller to a tab strip and lays out its initial tabs.
     * @param {HTMLElement} el Root element of the tab strip.
     * @returns {void}
     */
    init(el) {
      this.el = el;

      this.instanceId = instanceId;
      this.el.setAttribute('data-tabs-instance-id', this.instanceId);
      instanceId += 1;

      this.setupCustomProperties();
      this.setupStyleEl();
      this.setupEvents();
      this.layoutTabs();
      this.setupDraggabilly();
    }

    /**
     * Dispatches a tab event on the attached strip.
     * @param {string} eventName Custom event name.
     * @param {Object} data Event detail.
     * @returns {void}
     */
    emit(eventName, data) {
      this.el.dispatchEvent(new CustomEvent(eventName, { detail: data }));
    }

    /**
     * Publishes the tab content margin as a CSS custom property.
     * @returns {void}
     */
    setupCustomProperties() {
      this.el.style.setProperty('--tab-content-margin', `${ TAB_CONTENT_MARGIN }px`);
    }

    /**
     * Creates the stylesheet that holds calculated tab positions.
     * @returns {void}
     */
    setupStyleEl() {
      this.styleEl = document.createElement('style');
      this.el.appendChild(this.styleEl);
    }

    /**
     * Installs the resize, double-click, and initial tab-close listeners.
     * @returns {void}
     */
    setupEvents() {
      var obj = this;
      window.addEventListener('resize', function(_) {
        obj.cleanUpPreviouslyDraggedTabs();
        obj.layoutTabs();
      });

      this.el.addEventListener('dblclick', function(event) {
        if([obj.el, obj.tabContentEl].includes(event.target)) {
          var request = new CustomEvent('tabNew', { cancelable: true });
          if(obj.el.dispatchEvent(request)) obj.addTab();
        }
      });

      this.tabEls.forEach(function(tabEl) { obj.setTabCloseEventListener(tabEl); });
    }

    /**
     * Returns the tab elements in their current DOM order.
     * @returns {Array<HTMLElement>}
     */
    get tabEls() {
      return Array.prototype.slice.call(this.el.querySelectorAll('.tab'));
    }

    /**
     * Returns the element that contains the tab items.
     * @returns {HTMLElement}
     */
    get tabContentEl() {
      return this.el.querySelector('.tabs-content');
    }

    /**
     * Computes tab widths from available space, overlap, and width limits.
     * @returns {Array<number>}
     */
    get tabContentWidths() {
      const numberOfTabs = this.tabEls.length;
      const tabsContentWidth = this.tabContentEl.clientWidth;
      const tabsCumulativeOverlappedWidth = (numberOfTabs - 1) * TAB_CONTENT_OVERLAP_DISTANCE;
      const targetWidth = (tabsContentWidth - (2 * TAB_CONTENT_MARGIN) + tabsCumulativeOverlappedWidth) / numberOfTabs;
      const clampedTargetWidth = Math.max(TAB_CONTENT_MIN_WIDTH, Math.min(TAB_CONTENT_MAX_WIDTH, targetWidth));
      const flooredClampedTargetWidth = Math.floor(clampedTargetWidth);
      const totalTabsWidthUsingTarget = (flooredClampedTargetWidth * numberOfTabs) + (2 * TAB_CONTENT_MARGIN) - tabsCumulativeOverlappedWidth;
      const totalExtraWidthDueToFlooring = tabsContentWidth - totalTabsWidthUsingTarget;

      // TODO - Support tabs with different widths / e.g. "pinned" tabs
      const widths = [];
      let extraWidthRemaining = totalExtraWidthDueToFlooring;
      for(let i = 0; i < numberOfTabs; i += 1) {
        const extraWidth = flooredClampedTargetWidth < TAB_CONTENT_MAX_WIDTH && extraWidthRemaining > 0 ? 1 : 0;
        widths.push(flooredClampedTargetWidth + extraWidth);
        if(extraWidthRemaining > 0) extraWidthRemaining -= 1;
      }

      return widths;
    }

    /**
     * Computes the left position of each tab's content.
     * @returns {Array<number>}
     */
    get tabContentPositions() {
      const positions = [];
      const tabContentWidths = this.tabContentWidths;

      let position = TAB_CONTENT_MARGIN;
      tabContentWidths.forEach(function(width, i) {
        const offset = i * TAB_CONTENT_OVERLAP_DISTANCE;
        positions.push(position - offset);
        position += width;
      });

      return positions;
    }

    /**
     * Computes tab positions relative to the strip's inner margin.
     * @returns {Array<number>}
     */
    get tabPositions() {
      const positions = [];

      this.tabContentPositions.forEach(function(contentPosition) {
        positions.push(contentPosition - TAB_CONTENT_MARGIN);
      });

      return positions;
    }

    /**
     * Applies the computed positions and widths to the tab strip.
     * @returns {void}
     */
    layoutTabs() {
      var obj = this;
      const tabContentWidths = this.tabContentWidths;

      this.tabEls.forEach(function(tabEl, i) {
        const contentWidth = tabContentWidths[i];
        const width = contentWidth + (2 * TAB_CONTENT_MARGIN);

        tabEl.style.width = width + 'px';
        tabEl.removeAttribute('is-small');
        tabEl.removeAttribute('is-smaller');
        tabEl.removeAttribute('is-mini');

        if(contentWidth < TAB_SIZE_SMALL) tabEl.setAttribute('is-small', '');
        if(contentWidth < TAB_SIZE_SMALLER) tabEl.setAttribute('is-smaller', '');
        if(contentWidth < TAB_SIZE_MINI) tabEl.setAttribute('is-mini', '');
      });

      let styleHTML = '';
      this.tabPositions.forEach(function(position, i) {
        styleHTML += `
          .tabs[data-tabs-instance-id="${ obj.instanceId }"] .tab:nth-child(${ i + 1 }) {
            transform: translate3d(${ position }px, 0, 0)
          }
        `;
      });
      this.styleEl.innerHTML = styleHTML;
    }

    /**
     * Creates a tab element from the configured markup.
     * @returns {HTMLElement}
     */
    createNewTabEl() {
      const div = document.createElement('div');
      div.innerHTML = tabTemplate;
      return div.firstElementChild;
    }

    /**
     * Adds a tab, optionally animates it, and selects it unless it is opened in the background.
     * @param {Object} tabProperties Title, icon, and identifier for the tab.
     * @param {Object} [options] Animation and background-selection options.
     * @returns {HTMLElement}
     */
    addTab(tabProperties, { animate = true, background = false } = {}) {
      const tabEl = this.createNewTabEl();

      if(animate) {
        tabEl.classList.add('tab-was-just-added');
        setTimeout(function() { tabEl.classList.remove('tab-was-just-added'); }, 500);
      }

      tabProperties = Object.assign({}, defaultTapProperties, tabProperties);
      this.tabContentEl.appendChild(tabEl);
      this.setTabCloseEventListener(tabEl);
      this.updateTab(tabEl, tabProperties);
      this.emit('tabAdd', { tabEl });
      if(!background) this.setCurrentTab(tabEl);
      this.cleanUpPreviouslyDraggedTabs();
      this.layoutTabs();
      this.setupDraggabilly();
      return tabEl;
    }

    /**
     * Dispatches a close request when the tab's close button is clicked.
     * @param {HTMLElement} tabEl Tab that receives the listener.
     * @returns {void}
     */
    setTabCloseEventListener(tabEl) {
      var obj = this;
      tabEl.querySelector('.tab-close').addEventListener('click', function(_) { obj.emit('tabClose', { tabEl }); });
    }

    /**
     * Returns the active tab element, if any.
     * @returns {(HTMLElement|null)}
     */
    get activeTabEl() {
      return this.el.querySelector('.tab[active]');
    }

    /**
     * Reports whether the strip has an active tab.
     * @returns {boolean}
     */
    hasActiveTab() {
      return !!this.activeTabEl;
    }

    /**
     * Updates the active tab and dispatches the selection change.
     * @param {HTMLElement} tabEl Tab to select.
     * @returns {void}
     */
    setCurrentTab(tabEl) {
      const activeTabEl = this.activeTabEl;
      if(activeTabEl === tabEl) {
        return;
      }
      if(activeTabEl) {
        activeTabEl.removeAttribute('active');
      }
      tabEl.setAttribute('active', '');
      this.emit('activeTabChange', { tabEl });
    }

    /**
     * Removes a tab and selects a neighbor when the active tab is removed.
     * @param {HTMLElement} tabEl Tab to remove.
     * @returns {void}
     */
    removeTab(tabEl) {
      if(tabEl === this.activeTabEl) {
        if(tabEl.nextElementSibling) {
          this.setCurrentTab(tabEl.nextElementSibling);
        } else if(tabEl.previousElementSibling) {
          this.setCurrentTab(tabEl.previousElementSibling);
        }
      }
      this.emit('tabRemove', { tabEl });
      tabEl.parentNode.removeChild(tabEl);
      this.cleanUpPreviouslyDraggedTabs();
      this.layoutTabs();
      this.setupDraggabilly();
    }

    /**
     * Updates a tab's visible title and icon and records its supplied ID.
     * @param {HTMLElement} tabEl Existing tab.
     * @param {Object} tabProperties Title, icon, and identifier for the tab.
     * @returns {void}
     */
    updateTab(tabEl, tabProperties) {
      tabEl.querySelector('.tab-title').textContent = tabProperties.title;

      const faviconEl = tabEl.querySelector('.tab-favicon');
      if(tabProperties.favicon) {
        faviconEl.style.backgroundImage = `url('${ tabProperties.favicon }')`;
        faviconEl.removeAttribute('hidden', '');
      } else {
        faviconEl.setAttribute('hidden', '');
        faviconEl.removeAttribute('style');
      }

      if(tabProperties.id) {
        tabEl.setAttribute('data-tab-id', tabProperties.id);
      }
    }

    /**
     * Clears the temporary dragged state from all tabs.
     * @returns {void}
     */
    cleanUpPreviouslyDraggedTabs() {
      this.tabEls.forEach(function(tabEl) { tabEl.classList.remove('tab-was-just-dragged') });
    };

    /**
     * Provides the tab drag-initialization hook when dragging is available.
     * @returns {void}
     */
    setupDraggabilly() {
      var obj = this;
      const tabEls = this.tabEls;
      const tabPositions = this.tabPositions;

      if(this.isDragging) {
        this.isDragging = false;
        this.el.classList.remove('tabs-is-sorting');
        this.draggabillyDragging.element.classList.remove('tab-is-dragging');
        this.draggabillyDragging.element.style.transform = '';
        this.draggabillyDragging.dragEnd();
        this.draggabillyDragging.isDragging = false;
        this.draggabillyDragging.positionDrag = noop; // Prevent Draggabilly from updating tabEl.style.transform in later frames
        this.draggabillyDragging.destroy();
        this.draggabillyDragging = null;
      }

      this.draggabillies.forEach(function(d) { d.destroy(); });

      tabEls.forEach(function(tabEl, originalIndex) {
        const originalTabPositionX = tabPositions[originalIndex];
        const draggabilly = new Draggabilly(tabEl, {
          axis: 'x',
          handle: '.tab-drag-handle',
          containment: obj.tabContentEl
        });

        obj.draggabillies.push(draggabilly);

        draggabilly.on('pointerDown', function(_) {
          obj.setCurrentTab(tabEl);
        });

        draggabilly.on('dragStart',function(_) {
          obj.isDragging = true;
          obj.draggabillyDragging = draggabilly;
          tabEl.classList.add('tab-is-dragging');
          obj.el.classList.add('tabs-is-sorting');
        });

        draggabilly.on('dragEnd', function(_) {
          obj.isDragging = false;
          const finalTranslateX = parseFloat(tabEl.style.left, 10);
          tabEl.style.transform = `translate3d(0, 0, 0)`;

          // Animate dragged tab back into its place
          requestAnimationFrame(function(_) {
            tabEl.style.left = '0';
            tabEl.style.transform = `translate3d(${ finalTranslateX }px, 0, 0)`;

            requestAnimationFrame(function(_) {
              tabEl.classList.remove('tab-is-dragging');
              obj.el.classList.remove('tabs-is-sorting');

              tabEl.classList.add('tab-was-just-dragged');

              requestAnimationFrame(function(_) {
                tabEl.style.transform = '';

                obj.layoutTabs();
                obj.setupDraggabilly();
              });
            });
          });
        });

        draggabilly.on('dragMove', function(event, pointer, moveVector) {
          // Current index be computed within the event since it can change during the dragMove
          const tabEls = obj.tabEls;
          const currentIndex = tabEls.indexOf(tabEl);

          const currentTabPositionX = originalTabPositionX + moveVector.x;
          const destinationIndexTarget = closest(currentTabPositionX, tabPositions);
          const destinationIndex = Math.max(0, Math.min(tabEls.length, destinationIndexTarget));

          if(currentIndex !== destinationIndex) {
            obj.animateTabMove(tabEl, currentIndex, destinationIndex);
          }
        });
      });
    }

    /**
     * Moves a tab in DOM order, dispatches the reorder event, and updates the layout.
     * @param {HTMLElement} tabEl Tab being moved.
     * @param {number} originIndex Original order index.
     * @param {number} destinationIndex Destination order index.
     * @returns {void}
     */
    animateTabMove(tabEl, originIndex, destinationIndex) {
      if(destinationIndex < originIndex) {
        tabEl.parentNode.insertBefore(tabEl, this.tabEls[destinationIndex]);
      } else {
        tabEl.parentNode.insertBefore(tabEl, this.tabEls[destinationIndex + 1]);
      }
      this.emit('tabReorder', { tabEl, originIndex, destinationIndex });
      this.layoutTabs();
    }
  }

  return PRDC_TABS;
});
