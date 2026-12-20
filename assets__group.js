(function () {
  var gi = document.getElementById('ginfo');
  document.querySelectorAll('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () { var d = document.getElementById(b.dataset.open); if (d && d.showModal) d.showModal(); });
  });
  if (gi) gi.addEventListener('click', function (e) { if (e.target === gi) gi.close(); });
})();
