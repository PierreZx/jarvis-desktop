// Mapeia documentos abertos, camadas e exporta previsão PNG de cada um
var info = "PHOTOSHOP " + app.version + "\n";
info += "Docs abertos: " + app.documents.length + "\n";

function listaCamadas(grupo, nivel) {
    var r = "";
    for (var i = 0; i < grupo.layers.length; i++) {
        var l = grupo.layers[i];
        var indent = "";
        for (var n = 0; n < nivel; n++) indent += "    ";
        var tipo = l.typename;
        var detalhe = "";
        if (tipo == "ArtLayer") {
            detalhe = " kind:" + l.kind;
            var b = l.bounds;
            detalhe += " [" + b.left.value + "," + b.top.value + " " + b.right.value + "x" + b.bottom.value + "]";
        }
        r += indent + "- " + tipo + " '" + l.name + "' vis:" + l.visible + detalhe + "\n";
        if (tipo == "LayerSet") {
            r += listaCamadas(l, nivel + 1);
        }
    }
    return r;
}

for (var i = 0; i < app.documents.length; i++) {
    var d = app.documents[i];
    info += "DOC " + i + ": '" + d.name + "' " + d.width.value + "x" + d.height.value + "px mode:" + d.mode + " res:" + d.resolution + "dpi\n";
    info += listaCamadas(d, 1);

    // Exporta PNG achatado sem tocar no original
    try {
        var dup = d.duplicate();
        dup.flatten();
        var caminho = "C:/Users/Hugo Pierre/Jarvis/tempo/prev-" + i + ".png";
        dup.saveAs(new File(caminho), new PNGSaveOptions(), true, Extension.LOWERCASE);
        dup.close(SaveOptions.DONOTSAVECHANGES);
        info += "PNG salvo: " + caminho + "\n";
    } catch (e) {
        info += "ERRO PNG doc " + i + ": " + e.message + "\n";
    }
}

var f = new File("C:/Users/Hugo Pierre/Jarvis/tempo/ps-info.txt");
f.encoding = "UTF-8";
f.open("w");
f.write(info);
f.close();
"OK";
