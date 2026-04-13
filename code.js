"use strict";
/**
 * GASHA Design System - Figma Plugin
 * Analyze frames, edit text/colors/properties, and create design variations
 */
function rgbToHex(r, g, b) {
    const toHex = (v) => {
        const h = Math.round(v * 255).toString(16);
        return h.length === 1 ? "0" + h : h;
    };
    return "#" + toHex(r) + toHex(g) + toHex(b);
}
function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return {
        r: parseInt(h.substring(0, 2), 16) / 255,
        g: parseInt(h.substring(2, 4), 16) / 255,
        b: parseInt(h.substring(4, 6), 16) / 255,
    };
}
function getDims(node) {
    return {
        x: "x" in node ? node.x : 0,
        y: "y" in node ? node.y : 0,
        width: "width" in node ? node.width : 0,
        height: "height" in node ? node.height : 0,
    };
}
function collectAll(node, depth, parts, texts, fills) {
    const dims = getDims(node);
    parts.push({
        id: node.id,
        name: node.name,
        type: node.type,
        x: dims.x,
        y: dims.y,
        width: dims.width,
        height: dims.height,
        depth,
        childCount: "children" in node ? node.children.length : 0,
    });
    if (node.type === "TEXT") {
        const tn = node;
        let fontSize = "mixed";
        let fontFamily = "mixed";
        let fontWeight = "mixed";
        const fs = tn.fontSize;
        if (typeof fs === "number")
            fontSize = fs;
        const ff = tn.fontName;
        if (ff !== figma.mixed) {
            fontFamily = ff.family;
            fontWeight = ff.style;
        }
        texts.push({
            id: node.id,
            name: node.name,
            characters: tn.characters,
            fontSize,
            fontFamily,
            fontWeight,
            depth,
        });
    }
    try {
        if ("fills" in node) {
            const nodeFills = node.fills;
            if (nodeFills !== figma.mixed && Array.isArray(nodeFills)) {
                for (const fill of nodeFills) {
                    if (fill.type === "SOLID" && fill.visible !== false) {
                        fills.push({
                            id: node.id,
                            name: node.name,
                            type: node.type,
                            color: rgbToHex(fill.color.r, fill.color.g, fill.color.b),
                            opacity: fill.opacity !== undefined ? fill.opacity : 1,
                            depth,
                            width: dims.width,
                            height: dims.height,
                        });
                    }
                }
            }
        }
    }
    catch (_e) {
        // skip
    }
    if ("children" in node) {
        for (const child of node.children) {
            collectAll(child, depth + 1, parts, texts, fills);
        }
    }
}
function analyzeSelection() {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) {
        figma.notify("Please select a frame or group first");
        return null;
    }
    const node = selection[0];
    const validTypes = ["FRAME", "COMPONENT", "INSTANCE", "GROUP", "SECTION", "COMPONENT_SET"];
    if (!validTypes.includes(node.type)) {
        figma.notify("Please select a Frame, Component, Group, or Section");
        return null;
    }
    const dims = getDims(node);
    const parts = [];
    const texts = [];
    const fills = [];
    collectAll(node, 0, parts, texts, fills);
    return {
        frameId: node.id,
        frameName: node.name,
        frameWidth: dims.width,
        frameHeight: dims.height,
        parts,
        texts,
        fills,
        totalParts: parts.length,
    };
}
async function updateTextNode(nodeId, newText) {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node || node.type !== "TEXT") {
        figma.notify("Node is not a text layer");
        return;
    }
    const tn = node;
    const fontName = tn.fontName;
    if (fontName === figma.mixed) {
        const len = tn.characters.length;
        const fonts = new Set();
        for (let i = 0; i < len; i++) {
            const fn = tn.getRangeFontName(i, i + 1);
            fonts.add(fn.family + ":" + fn.style);
        }
        for (const f of fonts) {
            const [family, style] = f.split(":");
            await figma.loadFontAsync({ family, style });
        }
    }
    else {
        await figma.loadFontAsync(fontName);
    }
    tn.characters = newText;
    figma.notify("Updated: " + tn.name);
}
async function updateFillColor(nodeId, hexColor) {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node || !("fills" in node)) {
        figma.notify("Node doesn't support fills");
        return;
    }
    const gn = node;
    const currentFills = gn.fills;
    if (currentFills === figma.mixed) {
        figma.notify("Mixed fills — can't update");
        return;
    }
    const rgb = hexToRgb(hexColor);
    const newFills = currentFills.map((fill) => {
        if (fill.type === "SOLID") {
            return Object.assign(Object.assign({}, fill), { color: { r: rgb.r, g: rgb.g, b: rgb.b } });
        }
        return fill;
    });
    gn.fills = newFills;
    figma.notify("Color updated");
}
async function createVariation(msg) {
    const sourceNode = await figma.getNodeByIdAsync(msg.sourceFrameId);
    if (!sourceNode) {
        figma.notify("Source frame not found");
        return;
    }
    const clone = sourceNode.clone();
    clone.name = msg.newFrameName || clone.name + " - Variation";
    clone.x = sourceNode.x + sourceNode.width + 40;
    clone.y = sourceNode.y;
    const oldToNew = new Map();
    buildIdMap(sourceNode, clone, oldToNew);
    for (const edit of msg.textEdits) {
        const newId = oldToNew.get(edit.nodeId);
        if (!newId)
            continue;
        const textNode = await figma.getNodeByIdAsync(newId);
        if (!textNode || textNode.type !== "TEXT")
            continue;
        const tn = textNode;
        const fontName = tn.fontName;
        if (fontName === figma.mixed) {
            const len = tn.characters.length;
            const fonts = new Set();
            for (let i = 0; i < len; i++) {
                const fn = tn.getRangeFontName(i, i + 1);
                fonts.add(fn.family + ":" + fn.style);
            }
            for (const f of fonts) {
                const [family, style] = f.split(":");
                await figma.loadFontAsync({ family, style });
            }
        }
        else {
            await figma.loadFontAsync(fontName);
        }
        tn.characters = edit.newText;
    }
    for (const edit of msg.fillEdits) {
        const newId = oldToNew.get(edit.nodeId);
        if (!newId)
            continue;
        const fillNode = await figma.getNodeByIdAsync(newId);
        if (!fillNode || !("fills" in fillNode))
            continue;
        const gn = fillNode;
        const currentFills = gn.fills;
        if (currentFills === figma.mixed)
            continue;
        const rgb = hexToRgb(edit.newColor);
        const newFills = currentFills.map((fill) => {
            if (fill.type === "SOLID") {
                return Object.assign(Object.assign({}, fill), { color: { r: rgb.r, g: rgb.g, b: rgb.b } });
            }
            return fill;
        });
        gn.fills = newFills;
    }
    figma.currentPage.selection = [clone];
    figma.viewport.scrollAndZoomIntoView([clone]);
    figma.notify("Created variation: " + clone.name);
}
function buildIdMap(original, cloned, map) {
    map.set(original.id, cloned.id);
    if ("children" in original && "children" in cloned) {
        const origChildren = original.children;
        const cloneChildren = cloned.children;
        for (let i = 0; i < origChildren.length && i < cloneChildren.length; i++) {
            buildIdMap(origChildren[i], cloneChildren[i], map);
        }
    }
}
figma.showUI(__html__, {
    width: 480,
    height: 680,
    themeColors: true,
});
figma.ui.onmessage = async (msg) => {
    try {
        if (msg.type === "analyze") {
            const result = analyzeSelection();
            if (result) {
                figma.ui.postMessage({ type: "analysis", data: result });
            }
            else {
                figma.ui.postMessage({ type: "error", message: "No valid selection" });
            }
        }
        else if (msg.type === "selectPart" && msg.nodeId) {
            const node = await figma.getNodeByIdAsync(msg.nodeId);
            if (node && node.type !== "DOCUMENT" && node.type !== "PAGE") {
                figma.currentPage.selection = [node];
                figma.viewport.scrollAndZoomIntoView([node]);
            }
        }
        else if (msg.type === "updateText") {
            await updateTextNode(msg.nodeId, msg.newText);
        }
        else if (msg.type === "updateFill") {
            await updateFillColor(msg.nodeId, msg.newColor);
        }
        else if (msg.type === "createVariation") {
            await createVariation(msg);
        }
        else if (msg.type === "createComponent" && msg.nodeId) {
            const node = await figma.getNodeByIdAsync(msg.nodeId);
            if (node && node.type !== "DOCUMENT" && node.type !== "PAGE") {
                if (node.type === "COMPONENT") {
                    figma.notify("Already a component");
                    return;
                }
                const component = figma.createComponentFromNode(node);
                figma.currentPage.selection = [component];
                figma.viewport.scrollAndZoomIntoView([component]);
                figma.notify("Created component: " + component.name);
            }
        }
        else if (msg.type === "duplicatePart" && msg.nodeId) {
            const node = await figma.getNodeByIdAsync(msg.nodeId);
            if (node && node.type !== "DOCUMENT" && node.type !== "PAGE") {
                const sceneNode = node;
                const clone = sceneNode.clone();
                clone.x = sceneNode.x + 20;
                clone.y = sceneNode.y + 20;
                figma.currentPage.selection = [clone];
                figma.viewport.scrollAndZoomIntoView([clone]);
                figma.notify("Duplicated: " + clone.name);
            }
        }
        else if (msg.type === "extractToComponents") {
            const selection = figma.currentPage.selection;
            if (selection.length === 0) {
                figma.notify("Select a frame first");
                return;
            }
            const root = selection[0];
            if (!("children" in root)) {
                figma.notify("Selected node has no children");
                return;
            }
            let count = 0;
            const children = root.children;
            const toConvert = [];
            for (const child of children) {
                if (child.type !== "COMPONENT" && child.type !== "INSTANCE") {
                    toConvert.push(child);
                }
            }
            for (const child of toConvert) {
                try {
                    figma.createComponentFromNode(child);
                    count++;
                }
                catch (_e) {
                    // skip
                }
            }
            figma.notify("Created " + count + " components from direct children");
        }
    }
    catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        figma.notify("Error: " + message);
        console.error("Plugin error:", err);
    }
};
