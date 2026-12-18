// Diagnostico somente leitura: documento aberto, tamanho, arvore de camadas
var out = "PS " + app.version + "\nDocs: " + app.documents.length + "\n";

function lista(grupo, nivel) {
    var r = "";
    for (var i = 0; i < grupo.layers.length; i++) {
        var l = grupo.layers[i];
        var ind = "";
        for (var n = 0; n < nivel; n++) ind += "    ";
        var det = "";
        try {
            var b = l.bounds;
            det = " [" + Math.round(b[0].value) + "," + Math.round(b[1].value) + "," + Math.round(b[2].value) + "," + Math.round(b[3].value) + "]";
        } catch (e) { det = " [sem bounds]"; }
        r += ind + "[" + l.typename + "] '" + l.name + "' vis:" + l.visible + det + "\n";
        if (l.typename == "LayerSet") r += lista(l, nivel + 1);
    }
    return r;
}

for (var i = 0; i < app.documents.length; i++) {
    var d = app.documents[i];
    out += "\nDOC " + i + ": '" + d.name + "' path:" + (d.fullName ? d.fullName.fsName : "(sem path)") +
           " " + d.width.value + "x" + d.height.value + " res:" + d.resolution + "\n";
    out += lista(d, 1);
}

var f = new File("C:/Users/Hugo Pierre/Jarvis/tempo/diag.txt");
f.encoding = "UTF-8";
f.open("w");
f.write(out);
f.close();
"OK";
